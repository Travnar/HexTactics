// Ported from src/Tactics.Rules/GameRules.cs: the command dispatch, orders (with the Feint), initiative, the turn flow,
// moving, turning, attacking, end of activation, end of round, elimination, victory and the round limit.
// SpecialAttacks.Do is Task 10; UseSpecialAttack answers 'not ported yet' until then.
import { afterWoundingAttack, flies, hasAttackLeft, hasLeap, ignoresDisengage, mayAttack, mends, provokes } from './abilities';
import { type PlayerId, type TeamId, tileAt } from './board';
import { carryProblem, setDown } from './carrying';
import { openIfOnCoffer } from './coffers';
import { attackDice, canAttack, defenseDice, wounds as woundsFrom } from './combat';
import { DISENGAGE_DICE, LAVA_WOUNDS, MEND_HEAL, ORDERS_PER_ROUND, SPITE_WOUNDS } from './constants';
import { blades, roll, rollD20, shields } from './dice';
import type { AssignOrders, AttackFigure, Command, EndActivation, MoveFigure, TurnFigure } from './commands';
import { disengageStrikers, footprintAt, takeOffStrikers } from './disengage';
import type { ApplyResult, GameEvent } from './events';
import {
  type Figure, type GameState, activeOrderIndex, activePlayer, cardOf, footprint, heightAt, isEliminated, livingFiguresOfUnit,
  ownerOf, remainingLifeOfTeam, startActivation, teamsStanding, turnsPerRound,
} from './gameState';
import { type Hex, hexEq, hexKey } from './hex';
import { burns, defaultFacing, fallDice, landingFacings, reachable, tailFor } from './movement';
import { claimIfOnShrine } from './shrines';
import { ward } from './specialAttacks';

/** A handler's result: the new state and an error, or null when the command succeeded. */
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
    case 'MoveFigure': outcome = doMove(s, c, events); break;
    case 'TurnFigure': outcome = doTurn(s, c, events); break;
    case 'AttackFigure': outcome = doAttack(s, c, events); break;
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

// ---------- movement ----------

function doMove(s: GameState, m: MoveFigure, events: GameEvent[]): Outcome {
  const own = checkOwnFigure(s, m.player, m.figureId);
  if ('error' in own) return [s, own.error];
  const fig = own.fig;
  const act = s.current!;
  if (act.attacked.size > 0) return [s, "Figures can't move after the unit has attacked."];
  if (act.moved.has(fig.id)) return [s, 'That figure has already moved.'];
  if (m.useLeap && !hasLeap(cardOf(s, fig))) return [s, "That figure can't leap."];
  const path = reachable(s, fig.id, m.useLeap, m.facing).get(hexKey(m.destination));
  if (path === undefined) return [s, "That hex can't be reached."];
  const carryErr = carryProblem(s, fig, m.destination, m.carried);
  if (carryErr !== null) return [s, carryErr];
  if (m.facing !== null && !landingFacings(s, fig, m.destination).includes(m.facing)) return [s, "It can't face that way there."];
  const facing = m.facing ?? defaultFacing(s, fig, path);

  s = { ...s, current: { ...act, moved: new Set(act.moved).add(fig.id) } };
  const ignores = ignoresDisengage(cardOf(s, fig));
  const fly = flies(cardOf(s, fig));
  const strike = (strikers: readonly number[]): boolean => {
    let alive: boolean;
    [s, alive] = strikeMover(s, fig.id, strikers, events);
    return alive;
  };
  let segment: Hex[] = [];
  let at = fig.hex;
  let tail = fig.tail;
  for (const step of path) {
    if (!ignores && (!fly || hexEq(at, fig.hex))) {
      const mover = s.figures.get(fig.id)!;
      const strikers = fly
        ? takeOffStrikers(s, mover, m.destination, tail === null ? null : tailFor(m.destination, facing))
        : disengageStrikers(s, mover, footprintAt(at, tail), footprintAt(step, tail === null ? null : at));
      if (strikers.length > 0 && segment.length > 0) {
        events.push({ type: 'FigureMoved', figureId: fig.id, path: segment });
        segment = [];
      }
      if (!strike(strikers)) return [s, null];
    }
    // A large figure's tail follows onto the hex its head left.
    if (tail !== null) tail = at;
    s = { ...s, figures: new Map(s.figures).set(fig.id, { ...s.figures.get(fig.id)!, hex: step, tail }) };
    segment.push(step);
    const dice = fly ? 0 : fallDice(heightAt(s, at), heightAt(s, step));
    if (dice > 0) {
      events.push({ type: 'FigureMoved', figureId: fig.id, path: segment });
      segment = [];
      const [faces, r] = roll(s.rng, dice);
      s = { ...s, rng: r };
      const w = blades(faces);
      events.push({ type: 'FigureFell', figureId: fig.id, at: step, levels: heightAt(s, at) - heightAt(s, step), faces, wounds: w });
      s = applyWounds(s, fig.id, w, events);
      if (!s.figures.has(fig.id) || s.phase === 'GameOver') return [s, null];
    }
    at = step;
  }
  if (segment.length > 0) events.push({ type: 'FigureMoved', figureId: fig.id, path: segment });
  // On landing it turns to its facing; a large figure pivots on its head so its tail sits directly behind it, which can
  // draw disengage strikes from enemies only its old tail stood beside (a walker's; a flier's were counted at take-off).
  const endTail = tail === null ? null : tailFor(m.destination, facing);
  if (tail !== null && endTail !== null && !hexEq(endTail, tail) && !ignores && !fly
    && !strike(disengageStrikers(s, s.figures.get(fig.id)!, footprintAt(at, tail), footprintAt(at, endTail))))
    return [s, null];
  s = { ...s, figures: new Map(s.figures).set(fig.id, { ...s.figures.get(fig.id)!, facing, tail: endTail }) };
  events.push({ type: 'FigureTurned', figureId: fig.id, facing, tail: endTail });
  // Carried figures come down once the carrier's path is done; if a strike or fall stopped it above, they never left.
  s = setDown(s, fig.id, m.carried, events);
  s = burnIfOnLava(s, fig.id, events);
  s = openIfOnCoffer(s, fig.id, events);
  return [claimIfOnShrine(s, fig.id, events), null];
}

/** Rolls each striker's disengage strike in turn; false once the mover is destroyed or the game is over. */
function strikeMover(s: GameState, moverId: number, strikers: readonly number[], events: GameEvent[]): [GameState, boolean] {
  for (const strikerId of strikers) {
    if (!s.figures.has(strikerId)) continue;
    const [faces, r] = roll(s.rng, DISENGAGE_DICE);
    s = { ...s, rng: r };
    const w = blades(faces);
    events.push({ type: 'DisengageStruck', strikerId, moverId, faces, wounds: w });
    s = applyWounds(s, moverId, w, events);
    if (!s.figures.has(moverId) || s.phase === 'GameOver') return [s, false];
  }
  return [s, true];
}

/**
 * Turns a figure in place, in place of its move. A large figure pivots round its head: enemies only its old tail stood
 * beside get a disengage strike, and the hex its tail swings onto burns, opens a coffer or holds a shrine as on landing.
 */
function doTurn(s: GameState, t: TurnFigure, events: GameEvent[]): Outcome {
  const own = checkOwnFigure(s, t.player, t.figureId);
  if ('error' in own) return [s, own.error];
  const fig = own.fig;
  const act = s.current!;
  if (act.attacked.size > 0) return [s, "Figures can't turn after the unit has attacked."];
  if (act.moved.has(fig.id)) return [s, 'That figure has already moved.'];
  if (t.facing === fig.facing) return [s, 'It already faces that way.'];
  if (!landingFacings(s, fig, fig.hex).includes(t.facing)) return [s, "It can't face that way there."];

  s = { ...s, current: { ...act, moved: new Set(act.moved).add(fig.id) } };
  const endTail = fig.tail === null ? null : tailFor(fig.hex, t.facing);
  if (fig.tail !== null && endTail !== null && !ignoresDisengage(cardOf(s, fig))) {
    let alive: boolean;
    [s, alive] = strikeMover(s, fig.id, disengageStrikers(s, fig, [fig.hex, fig.tail], [fig.hex, endTail]), events);
    if (!alive) return [s, null];
  }
  s = { ...s, figures: new Map(s.figures).set(fig.id, { ...s.figures.get(fig.id)!, facing: t.facing, tail: endTail }) };
  events.push({ type: 'FigureTurned', figureId: fig.id, facing: t.facing, tail: endTail });
  if (endTail === null) return [s, null];
  const tail = endTail;
  if (burns(s, s.figures.get(fig.id)!, tail)) {
    events.push({ type: 'TerrainWounded', figureId: fig.id, terrain: 'Lava' });
    s = applyWounds(s, fig.id, LAVA_WOUNDS, events);
    if (!s.figures.has(fig.id) || s.phase === 'GameOver') return [s, null];
  }
  s = openIfOnCoffer(s, fig.id, events);
  const tile = tileAt(s.board, tail);
  if (s.figures.has(fig.id) && s.phase !== 'GameOver' && tile !== undefined && tile.shrine !== 'None')
    events.push({ type: 'ShrineClaimed', figureId: fig.id, at: tail, shrine: tile.shrine });
  return [s, null];
}

/**
 * Wounds a living figure that stands on lava (after a move ends there, or after a pull). Emits TerrainWounded and then
 * the usual wound, destroyed, elimination and game-end events.
 */
export function burnIfOnLava(s: GameState, figureId: number, events: GameEvent[]): GameState {
  const f = s.figures.get(figureId);
  if (s.phase === 'GameOver' || f === undefined || !footprint(f).some((h) => burns(s, f, h))) return s;
  events.push({ type: 'TerrainWounded', figureId, terrain: 'Lava' });
  return applyWounds(s, figureId, LAVA_WOUNDS, events);
}

// ---------- attacks ----------

function doAttack(s: GameState, a: AttackFigure, events: GameEvent[]): Outcome {
  const own = checkOwnFigure(s, a.player, a.attackerId);
  if ('error' in own) return [s, own.error];
  const attacker = own.fig;
  const act = s.current!;
  if (!hasAttackLeft(act, attacker, cardOf(s, attacker))) return [s, 'That figure has already attacked.'];
  const target = s.figures.get(a.targetId);
  if (target === undefined) return [s, 'No such target.'];
  if (!mayAttack(s, attacker, target)) return [s, 'That figure has already attacked that target.'];
  if (!canAttack(s, attacker, target)) return [s, "That target can't be attacked from here."];

  const atkDice = attackDice(s, attacker, target);
  const defDice = defenseDice(s, attacker, target);
  const [atk, rng1] = roll(s.rng, atkDice);
  const [def, rng2] = roll(rng1, defDice);
  let w = woundsFrom(blades(atk), shields(def));
  s = {
    ...s,
    rng: rng2,
    current: {
      ...act,
      attacked: new Set(act.attacked).add(attacker.id),
      attackedTargets: new Set(act.attackedTargets).add(target.id),
      shots: [...act.shots, { attackerId: attacker.id, targetId: target.id }],
    },
  };
  events.push({ type: 'AttackResolved', attackerId: attacker.id, targetId: target.id, attackFaces: atk, defenseFaces: def, wounds: w });
  [s, w] = ward(s, target, w, events);
  s = applyWounds(s, target.id, w, events);
  if (s.phase !== 'GameOver' && w > 0 && s.figures.has(target.id))
    s = afterWoundingAttack(s, attacker, s.figures.get(target.id)!, events);
  if (s.phase !== 'GameOver' && s.figures.has(target.id) && provokes(s, attacker, target, atk, def)) {
    events.push({ type: 'SpiteStruck', defenderId: target.id, attackerId: attacker.id, wounds: SPITE_WOUNDS });
    s = applyWounds(s, attacker.id, SPITE_WOUNDS, events);
  }
  return [s, null];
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
