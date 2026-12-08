// Ported from src/Tactics.Rules/GameRules.cs: the command dispatch, orders (with the Feint), initiative, the turn flow,
// end of activation, end of round, elimination, victory and the round limit. The move, turn and attack handlers
// (DoMove, DoTurn, DoAttack, BurnIfOnLava, StrikeMover) and SpecialAttacks.Do are Tasks 8 and 10; their commands answer
// 'not ported yet' until then.
import type { PlayerId, TeamId } from './board';
import { MEND_HEAL, ORDERS_PER_ROUND } from './constants';
import { rollD20 } from './dice';
import type { AssignOrders, Command, EndActivation } from './commands';
import type { ApplyResult, GameEvent } from './events';
import {
  type Figure, type GameState, activeOrderIndex, activePlayer, cardOf, isEliminated, livingFiguresOfUnit, ownerOf,
  remainingLifeOfTeam, startActivation, teamsStanding, turnsPerRound,
} from './gameState';
import { mends } from './abilities';

/** Task 8/10 handlers' result: the new state and an error, or null when the command succeeded. */
type Outcome = readonly [GameState, string | null];

/** The single entry point for changing a game: commands in, new state and events out. */
export function apply(s: GameState, c: Command): ApplyResult {
  if (c.player < 0 || c.player >= s.players.length) return fail(s, 'No such player.');
  if (s.phase === 'GameOver') return fail(s, 'The game is over.');
  const events: GameEvent[] = [];
  let outcome: Outcome;
  switch (c.type) {
    case 'AssignOrders': outcome = doAssignOrders(s, c, events); break;
    case 'EndActivation': outcome = doEnd(s, c, events); break;
    case 'MoveFigure': // TODO(Task 8): DoMove
    case 'TurnFigure': // TODO(Task 8): DoTurn
    case 'AttackFigure': // TODO(Task 8): DoAttack
    case 'UseSpecialAttack': // TODO(Task 10): SpecialAttacks.Do
      outcome = [s, 'not ported yet'];
      break;
    default: outcome = [s, 'Unknown command.'];
  }
  const [next, error] = outcome;
  return error === null ? { state: next, events, ok: true, error: null } : fail(s, error);
}

const fail = (s: GameState, error: string): ApplyResult => ({ state: s, events: [], ok: false, error });

// ---------- orders and initiative ----------

function doAssignOrders(s: GameState, a: AssignOrders, events: GameEvent[]): Outcome {
  if (s.phase !== 'AssignOrders') return [s, 'Orders can only be assigned at the start of a round.'];
  if (isEliminated(s, a.player)) return [s, 'An eliminated player has no orders to give.'];
  if (s.orders.has(a.player)) return [s, 'Orders already assigned this round.'];
  if (!a.unitIds || a.unitIds.length !== ORDERS_PER_ROUND) return [s, `Assign exactly ${ORDERS_PER_ROUND} Order markers.`];
  for (const id of a.unitIds) {
    const u = s.units.get(id);
    if (u === undefined || u.owner !== a.player) return [s, `'${id}' is not one of your units.`];
    if (livingFiguresOfUnit(s, u).length === 0) return [s, `'${id}' has no figures left.`];
  }
  if (a.feint !== null) {
    const fu = s.units.get(a.feint);
    if (fu === undefined || fu.owner !== a.player) return [s, `The Feint must go on one of your units, not '${a.feint}'.`];
    if (livingFiguresOfUnit(s, fu).length === 0) return [s, `'${a.feint}' has no figures left to hold the Feint.`];
  }
  const feints = new Map(s.feints);
  if (a.feint !== null) feints.set(a.player, a.feint);
  else feints.delete(a.player);
  s = { ...s, orders: new Map(s.orders).set(a.player, [...a.unitIds]), feints };
  events.push({ type: 'OrdersCommitted', player: a.player });

  const living = s.players.filter((p) => !isEliminated(s, p.id)).map((p) => p.id);
  if (living.every((p) => s.orders.has(p))) {
    s = rollInitiative(s, living, events);
    s = startNextTurn(s, events);
  }
  return [s, null];
}

/**
 * C# `RollComparer`: compares two players' roll sequences element by element, then by length. Sequences are unique
 * once ties are resolved, so no two compare equal.
 */
function compareRolls(x: readonly number[], y: readonly number[]): number {
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
  return Math.sign(x.length - y.length);
}

function rollInitiative(s: GameState, living: readonly PlayerId[], events: GameEvent[]): GameState {
  let r = s.rng;
  const rolls = new Map<PlayerId, number[]>(living.map((p) => [p, []]));
  for (const p of living) {
    let v: number;
    [v, r] = rollD20(r);
    rolls.get(p)!.push(v);
  }
  // Tied players re-roll among themselves until every player's roll sequence is unique. C# `GroupBy(...).Where(Count > 1)
  // .SelectMany(g => g)` lists the tied players group by group, groups in order of first appearance, and the re-rolls
  // are drawn in that order (so not always in player order).
  for (;;) {
    const groups = new Map<string, PlayerId[]>();
    for (const p of living) {
      const key = rolls.get(p)!.join(',');
      const g = groups.get(key);
      if (g) g.push(p);
      else groups.set(key, [p]);
    }
    const tied = [...groups.values()].filter((g) => g.length > 1).flat();
    if (tied.length === 0) break;
    for (const p of tied) {
      let v: number;
      [v, r] = rollD20(r);
      rolls.get(p)!.push(v);
    }
  }
  // OrderByDescending is a stable sort; Array.prototype.sort is stable too.
  const order = [...living].sort((a, b) => compareRolls(rolls.get(b)!, rolls.get(a)!));
  events.push({ type: 'InitiativeRolled', rolls: new Map(living.map((p) => [p, rolls.get(p)![0]!] as const)), turnOrder: order });
  return {
    ...s,
    rng: r,
    phase: 'Turns',
    turnOrder: order,
    turnIndex: 0,
    current: null,
    revealedCount: new Map(s.players.map((p) => [p.id, 0] as const)),
  };
}

// ---------- turn flow ----------

/** Starts the turn at turnIndex, skipping turns that can't be taken, ending the round if needed. */
function startNextTurn(s: GameState, events: GameEvent[]): GameState {
  for (;;) {
    if (s.turnIndex >= turnsPerRound(s)) return endRound(s, events);
    const p = activePlayer(s);
    const k = activeOrderIndex(s);
    s = { ...s, revealedCount: new Map(s.revealedCount).set(p, k + 1) };
    const unitId = s.orders.get(p)?.[k] ?? '';
    const unit = s.units.get(unitId);
    if (isEliminated(s, p) || unit === undefined || livingFiguresOfUnit(s, unit).length === 0) {
      events.push({ type: 'TurnSkipped', player: p, orderIndex: k, unitId });
      s = { ...s, turnIndex: s.turnIndex + 1 };
      continue;
    }
    events.push({ type: 'TurnStarted', player: p, orderIndex: k, unitId });
    return { ...s, current: startActivation(unitId) };
  }
}

function endRound(s: GameState, events: GameEvent[]): GameState {
  events.push({ type: 'RoundEnded', round: s.round });
  s = {
    ...s,
    round: s.round + 1,
    phase: 'AssignOrders',
    orders: new Map(),
    feints: new Map(),
    current: null,
    turnIndex: 0,
    revealedCount: new Map(s.players.map((p) => [p.id, 0] as const)),
  };
  if (s.round > s.rules.rounds) {
    // OrderByDescending is stable: ties keep player order, as teamsStanding lists them.
    const standing = teamsStanding(s).map((t) => ({ team: t, life: remainingLifeOfTeam(s, t) })).sort((a, b) => b.life - a.life);
    const draw = standing.length === 0 || (standing.length > 1 && standing[0]!.life === standing[1]!.life);
    return endGame(s, draw ? null : standing[0]!.team, events);
  }
  return s;
}

function endGame(s: GameState, winner: TeamId | null, events: GameEvent[]): GameState {
  events.push({ type: 'GameEnded', winningTeam: winner, isDraw: winner === null });
  return { ...s, phase: 'GameOver', current: null, winningTeam: winner, isDraw: winner === null };
}

function doEnd(s: GameState, e: EndActivation, events: GameEvent[]): Outcome {
  const err = checkActive(s, e.player);
  if (err !== null) return [s, err];
  // TODO(Task 9): `mends` is a stub returning no pairs until Abilities.cs is ported.
  for (const { healer, patient } of mends(s)) {
    const p = s.figures.get(patient.id)!;
    const healed = Math.min(MEND_HEAL, p.wounds);
    s = { ...s, figures: new Map(s.figures).set(p.id, { ...p, wounds: p.wounds - healed }) };
    events.push({ type: 'FigureMended', healerId: healer.id, figureId: p.id, healed, remainingLife: cardOf(s, p).life - (p.wounds - healed) });
  }
  s = { ...s, current: null, turnIndex: s.turnIndex + 1 };
  return [startNextTurn(s, events), null];
}

export function checkActive(s: GameState, p: PlayerId): string | null {
  if (s.phase !== 'Turns' || s.current === null) return 'It is not time to act.';
  if (activePlayer(s) !== p) return 'It is not your turn.';
  return null;
}

/** C# `CheckOwnFigure`: the error text, or the figure when it belongs to the acting unit. */
export function checkOwnFigure(s: GameState, p: PlayerId, figureId: number): { readonly error: string } | { readonly fig: Figure } {
  const err = checkActive(s, p);
  if (err !== null) return { error: err };
  const f = s.figures.get(figureId);
  if (f === undefined) return { error: 'No such figure.' };
  if (f.unitId !== s.current!.unitId) return { error: 'That figure is not part of the unit taking this turn.' };
  return { fig: f };
}

/** Applies wounds, destroying the figure at 0 life and checking for elimination and victory. */
export function applyWounds(s: GameState, figureId: number, wounds: number, events: GameEvent[]): GameState {
  const f = s.figures.get(figureId);
  if (wounds <= 0 || f === undefined) return s;
  const card = cardOf(s, f);
  const total = Math.min(card.life, f.wounds + wounds);
  const dealt = total - f.wounds;
  events.push({ type: 'FigureWounded', figureId, wounds: dealt, remainingLife: card.life - total });
  if (total < card.life) return { ...s, figures: new Map(s.figures).set(figureId, { ...f, wounds: total }) };

  const owner = ownerOf(s, f);
  const figures = new Map(s.figures);
  figures.delete(figureId);
  s = { ...s, figures };
  events.push({ type: 'FigureDestroyed', figureId });
  if (isEliminated(s, owner)) {
    events.push({ type: 'PlayerEliminated', player: owner });
    const teams = teamsStanding(s);
    if (teams.length <= 1) return endGame(s, teams.length === 1 ? teams[0]! : null, events);
  }
  return s;
}
