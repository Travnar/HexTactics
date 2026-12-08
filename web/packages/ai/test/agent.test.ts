// Ported from tests/Tactics.Ai.Tests/AgentTests.cs
import { describe, expect, it } from 'vitest';
import {
  ABILITY_IDS,
  ARMY_POINT_BUDGET,
  type Army,
  type Board,
  type Command,
  DIRECTIONS,
  EMPTY_SETTINGS,
  type GameEvent,
  type GameState,
  HIDDEN,
  MAX_ROUNDS,
  type PlayerId,
  type PlayerSlot,
  activePlayer,
  addAbility,
  apply,
  assignOrders,
  attackFigure,
  carryEligible,
  createGame,
  distance,
  endActivation,
  figureAt,
  fromOffsetOddR,
  hexAdd,
  hexEq,
  hexKey,
  inFront,
  loadBoard,
  reachable,
  rng,
  sees,
  settingsOf,
  sortedById,
  toOffsetOddR,
  viewFor,
  withAbility,
} from '@shackle/rules';
import { allOrders, doCmd, endUntilActive, three } from '../../rules/test/helpers/driver';
import { P, armies, cards, emberfrost, face, faceToward, flat, only, place, ridge, slots, twoPlayer } from '../../rules/test/helpers/testGames';
import { type Agent, GreedyAgent, expectedWounds, moreBlocksThanHits, runMatch, woundDistribution } from '../src/index';

const H = fromOffsetOddR;
const SLOW = Boolean(process.env.SLOW);
/** The seed count for a slow C# loop: all of it with SLOW=1, else a fifth of it (at least 4). */
const seeds = (csCount: number): number => (SLOW ? csCount : Math.max(4, Math.trunc(csCount / 5)));
/** Generous per-test timeout for the whole-match tests (ms). */
const MATCH_TIMEOUT = SLOW ? 3_600_000 : 600_000;

function agents(n: number, make?: (i: number) => Agent): Map<PlayerId, Agent> {
  const m = new Map<PlayerId, Agent>();
  for (let i = 0; i < n; i++) m.set(P(i), make?.(i) ?? new GreedyAgent(BigInt(i + 1)));
  return m;
}

class CheckingAgent implements Agent {
  calls = 0;
  constructor(private readonly inner: Agent) {}

  decide(view: GameState, me: PlayerId): Command {
    this.calls++;
    expect(view.rng).toEqual(rng(0n));
    for (const [p, orders] of view.orders) {
      if (p === me) continue;
      for (let k = view.revealedCount.get(p)!; k < orders.length; k++) expect(orders[k]).toBe(HIDDEN);
    }
    return this.inner.decide(view, me);
  }
}

class TimedAgent implements Agent {
  constructor(private readonly inner: Agent, private readonly report: (ms: number) => void) {}

  decide(view: GameState, me: PlayerId): Command {
    const start = performance.now();
    const c = this.inner.decide(view, me);
    this.report(Math.trunc(performance.now() - start));
    return c;
  }
}

/** The usual game on a flat 14x10 board, Halveth's and Kesh's units under every order, player 0 to act. */
function halvethActing(board: Board = flat(14, 10)): GameState {
  let s = twoPlayer(1n, board);
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return s;
}

const withMoved = (s: GameState, ...ids: number[]): GameState => ({ ...s, current: { ...s.current!, moved: new Set(ids) } });

/**
 * Halveth at (5,5) facing east, walled in by tall columns on every side (but the west, if `westOpen`);
 * Kesh at `keshAt`, west of it.
 */
function walledIn(keshAt: ReturnType<typeof H>, westOpen = true): GameState {
  const halveth = H(5, 5);
  const open = westOpen ? hexAdd(halveth, DIRECTIONS[3]!) : null;
  const board = flat(14, 10, 2, (c, r) => {
    const h = H(c, r);
    return distance(h, halveth) === 1 && !(open !== null && hexEq(h, open)) ? 5 : 0;
  });
  let s = halvethActing(board);
  s = only(s, 1, 6);
  s = place(s, 1, halveth);
  s = place(s, 6, keshAt);
  s = face(s, 1, 0);
  return faceToward(s, 6, halveth);
}

/** The commands the opponent issues for the active unit, applied in turn, up to its EndActivation; and the state after. */
function activation(s: GameState): [Command[], GameState] {
  const issued: Command[] = [];
  const agent = new GreedyAgent(1n);
  for (let i = 0; i < 10; i++) {
    const c = agent.decide(viewFor(s, P(0)), P(0));
    issued.push(c);
    if (c.type === 'EndActivation') break;
    [s] = doCmd(s, c);
    if (s.phase === 'GameOver') break;
  }
  return [issued, s];
}

/** A flat 14x10 ground map loaded from JSON, with the terrain letter `letter` on the listed hexes. */
function terrainMap(letter: string, hexes: readonly ReturnType<typeof H>[]): Board {
  const grid = (at: (c: number, r: number) => string): string[] =>
    Array.from({ length: 10 }, (_, r) => Array.from({ length: 14 }, (_, c) => at(c, r)).join(''));
  const zone = (row: number): number[][] => Array.from({ length: 14 }, (_, c) => [c, row]);
  return loadBoard(JSON.stringify({
    name: 'Terrain',
    heights: grid(() => '0'),
    terrain: grid((c, r) => (hexes.some((h) => hexEq(h, H(c, r))) ? letter : 'G')),
    startZones: [zone(0), zone(9)],
  }));
}

/** A flat 14x10 ground map loaded from JSON, with lava on the listed hexes. */
const lavaMap = (...lava: ReturnType<typeof H>[]): Board => terrainMap('L', lava);

/** A flat 14x10 ground map loaded from JSON, with ice on the listed hexes. */
const iceMap = (...ice: ReturnType<typeof H>[]): Board => terrainMap('I', ice);

/** 24x24 board with 8 start zones around the edge. */
function eightZoneBoard(): Board {
  const f = flat(24, 24, 1, (c, r) => (Math.trunc(c / 4) + Math.trunc(r / 4)) % 3);
  const anchors: [number, number][] = [[1, 1], [11, 0], [20, 1], [21, 11], [20, 21], [11, 22], [1, 21], [0, 11]];
  const zones = anchors.map(([c0, r0]) => {
    const list: ReturnType<typeof H>[] = [];
    for (let dc = 0; dc < 3; dc++) for (let dr = 0; dr < 2; dr++) list.push(H(c0 + dc, r0 + dr));
    return list;
  });
  return { name: 'Eight', tiles: f.tiles, startZones: zones };
}

/**
 * The army drafter (C# `ArmyDrafter.Choose`) arrives with Task 3. Until then the two drafted-army smoke tests are skipped;
 * the import is dynamic so this file type-checks without the module.
 */
const DRAFTER_PENDING = true;
async function chooseArmy(cs: ReturnType<typeof cards>, budget: number, zone: number, seed: bigint): Promise<readonly string[]> {
  const mod = (await import('../src/armyDrafter' as string)) as {
    chooseArmy: (c: ReturnType<typeof cards>, b: number, z: number, s: bigint) => readonly string[];
  };
  return mod.chooseArmy(cs, budget, zone, seed);
}

describe('AgentTests', () => {
  it('Odds_KnownValues', () => {
    expect(expectedWounds(1, 0)).toBeCloseTo(0.5, 6);
    expect(expectedWounds(2, 2)).toBeCloseTo(0.375, 6);
    expect(expectedWounds(0, 3)).toBeCloseTo(0.0, 6);
    expect(expectedWounds(3, 0)).toBeCloseTo(1.5, 6);
    const dist = woundDistribution(2, 2);
    expect(dist.reduce((a, b) => a + b, 0)).toBeCloseTo(1.0, 6);
    expect(dist[2]).toBeCloseTo(0.0625, 6);
    expect(dist[1]).toBeCloseTo(0.25, 6);
    expect(dist[0]).toBeCloseTo(0.6875, 6);
  });

  it('Agent_OnlyIssuesLegalCommands', () => {
    const { final, commands } = runMatch(twoPlayer(3n), agents(2));
    expect(final.phase).toBe('GameOver');
    expect(commands).toBeGreaterThan(10);
  }, MATCH_TIMEOUT);

  it('Agent_NeverSeesHiddenOrders', () => {
    const a = new CheckingAgent(new GreedyAgent(1n));
    const b = new CheckingAgent(new GreedyAgent(2n));
    runMatch(twoPlayer(8n), new Map<PlayerId, Agent>([[P(0), a], [P(1), b]]));
    expect(a.calls > 0 && b.calls > 0).toBe(true);
  }, MATCH_TIMEOUT);

  it('Agent_WithNoOptions_EndsActivation', () => {
    const s = withMoved(halvethActing(), 1);
    expect(new GreedyAgent(1n).decide(viewFor(s, P(0)), P(0))).toEqual(endActivation(P(0)));
  });

  it('Agent_NeverAttacksWhatItCantSee', () => {
    // Halveth has moved and faces east; Kesh stands right behind it.
    let s = halvethActing();
    s = face(place(place(only(s, 1, 6), 1, 5, 5), 6, 4, 5), 1, 0);
    s = withMoved(s, 1);
    const c = new GreedyAgent(1n).decide(viewFor(s, P(0)), P(0));
    expect(c.type === 'AttackFigure' && c.targetId === 6, JSON.stringify(c)).toBe(false);
  });

  it('Agent_FacesTheThreatWhenItLands', () => {
    // Halveth faces north with Kesh two hexes west; wherever it goes, it ends facing Kesh.
    let s = halvethActing();
    s = faceToward(place(place(only(s, 1, 6), 1, 5, 5), 6, 3, 5), 1, H(5, 0));
    const c = new GreedyAgent(1n).decide(viewFor(s, P(0)), P(0));
    expect(c.type).toBe('MoveFigure');
    [s] = doCmd(s, c);
    expect(sees(s, s.figures.get(1)!, s.figures.get(6)!), `${JSON.stringify(c)} left Kesh behind`).toBe(true);
  });

  it('Agent_FinishesASeededGame_WithNoRejectedCommands', () => {
    // runMatch throws on any command the rules reject.
    const { final } = runMatch(twoPlayer(5n, ridge()), agents(2));
    expect(final.phase).toBe('GameOver');
  }, MATCH_TIMEOUT);

  it('Agent_TurnsToAttack_WhenItStandsStill', () => {
    // Kesh stands on the one open hex, right behind Halveth: Halveth can't go anywhere, but it can turn and strike.
    let s = walledIn(H(4, 5));
    expect(reachable(s, 1, false).size).toBe(0);
    const before = s;
    let issued: Command[];
    [issued, s] = activation(s);
    const turn = issued[0]!;
    if (turn.type !== 'TurnFigure') throw new Error(`expected TurnFigure, got ${JSON.stringify(turn)}`);
    expect(turn.figureId).toBe(1);
    expect(inFront(before.figures.get(1)!.hex, turn.facing, before.figures.get(6)!.hex)).toBe(true);
    expect(issued[1]).toEqual(attackFigure(P(0), 1, 6));
  });

  it('Agent_TurnsToFaceAThreat_WhenItWontMove', () => {
    // Kesh three hexes west can reach Halveth next turn; Halveth is walled in, so it turns to face him.
    let s = walledIn(H(2, 5), false);
    expect(reachable(s, 1, false).size).toBe(0);
    let issued: Command[];
    [issued, s] = activation(s);
    expect(issued.some((c) => c.type === 'TurnFigure')).toBe(true);
    expect(sees(s, s.figures.get(1)!, s.figures.get(6)!)).toBe(true);
  });

  it('Agent_DoesNotTurnForNothing', () => {
    let s = halvethActing();
    s = place(place(only(s, 1, 6), 1, 1, 1), 6, 12, 8);
    expect(activation(s)[0].some((c) => c.type === 'TurnFigure')).toBe(false);
  });

  it('Agent_TakesAvailableKill', () => {
    let s = halvethActing();
    s = place(place(place(only(s, 1, 6, 8), 1, 5, 5), 6, 6, 5), 8, 4, 5);
    const agent = new GreedyAgent(1n);
    for (let i = 0; i < 5; i++) {
      const c = agent.decide(viewFor(s, P(0)), P(0));
      if (c.type === 'AttackFigure') {
        expect(c.targetId).toBe(8);
        return;
      }
      expect(c.type).toBe('MoveFigure');
      [s] = doCmd(s, c);
    }
    expect.fail('agent never attacked');
  });

  it('Agent_AvoidsEndingOnLava_WhenEqualAlternative', () => {
    const setup = (board: Board): GameState => place(place(only(halvethActing(board), 1, 6), 1, 2, 5), 6, 5, 5);
    const kesh = H(5, 5);

    // on plain ground Halveth closes to a hex next to Kesh; several such hexes score the same
    const plain = setup(lavaMap());
    const first = new GreedyAgent(1n).decide(viewFor(plain, P(0)), P(0));
    if (first.type !== 'MoveFigure') throw new Error(`expected MoveFigure, got ${JSON.stringify(first)}`);
    expect(distance(first.destination, kesh)).toBe(1);

    // make exactly that hex lava: the agent picks an otherwise-equal ground hex instead
    const lava = setup(lavaMap(first.destination));
    const second = new GreedyAgent(1n).decide(viewFor(lava, P(0)), P(0));
    if (second.type !== 'MoveFigure') throw new Error(`expected MoveFigure, got ${JSON.stringify(second)}`);
    expect(second.destination).not.toEqual(first.destination);
    expect(lava.board.tiles.get(hexKey(second.destination))!.terrain).toBe('Ground');
    expect(distance(second.destination, kesh)).toBe(1);
    expect(second.useLeap).toBe(first.useLeap);
  });

  it('Agent_PrefersGroundOverIce_WhenEqualAlternative', () => {
    const setup = (board: Board): GameState => place(place(only(halvethActing(board), 1, 6), 1, 2, 5), 6, 5, 5);
    const kesh = H(5, 5);

    // on plain ground Halveth closes to a hex next to Kesh; several such hexes score the same
    const plain = setup(iceMap());
    const first = new GreedyAgent(1n).decide(viewFor(plain, P(0)), P(0));
    if (first.type !== 'MoveFigure') throw new Error(`expected MoveFigure, got ${JSON.stringify(first)}`);
    expect(distance(first.destination, kesh)).toBe(1);

    // make exactly that hex ice (a defense die less while standing on it): the agent picks an otherwise-equal ground hex
    const ice = setup(iceMap(first.destination));
    const second = new GreedyAgent(1n).decide(viewFor(ice, P(0)), P(0));
    if (second.type !== 'MoveFigure') throw new Error(`expected MoveFigure, got ${JSON.stringify(second)}`);
    expect(second.destination).not.toEqual(first.destination);
    expect(ice.board.tiles.get(hexKey(second.destination))!.terrain).toBe('Ground');
    expect(distance(second.destination, kesh)).toBe(1);
    expect(second.useLeap).toBe(first.useLeap);
  });

  it('Agent_AssignsOwnLivingUnits', () => {
    const s = twoPlayer(2n);
    const c = new GreedyAgent(1n).decide(viewFor(s, P(1)), P(1));
    if (c.type !== 'AssignOrders') throw new Error(`expected AssignOrders, got ${JSON.stringify(c)}`);
    expect(c.unitIds).toHaveLength(3);
    for (const id of c.unitIds) expect(s.units.get(id)!.owner).toBe(P(1));
  });

  it('Agent_RaisesAFallenSquadFigure_WhenNothingIsInReach', () => {
    const cs = new Map(cards());
    cs.set('warden_halveth', addAbility(cs.get('warden_halveth')!, { id: ABILITY_IDS.Raise, name: 'Rekindle', text: '', settings: EMPTY_SETTINGS }));
    let s = createGame(flat(14, 10), cs, armies(), slots('ironbound', 'unfettered'), 1n);
    const figs = new Map(s.figures);
    figs.delete(4); // a Sentinel has fallen
    s = { ...s, figures: figs };
    [s] = doCmd(s, assignOrders(P(0), ['0:warden_halveth', '0:warden_halveth', '0:warden_halveth']));
    [s] = doCmd(s, assignOrders(P(1), ['1:kesh_brokenchain', '1:kesh_brokenchain', '1:kesh_brokenchain']));
    while (activePlayer(s) !== P(0)) [s] = doCmd(s, endActivation(activePlayer(s)));
    const agent = new GreedyAgent(1n);
    const events: GameEvent[] = [];
    for (let i = 0; i < 10 && s.phase === 'Turns' && activePlayer(s) === P(0); i++) {
      const c = agent.decide(viewFor(s, P(0)), P(0));
      let ev: GameEvent[];
      [s, ev] = doCmd(s, c);
      events.push(...ev);
      if (c.type === 'EndActivation') break;
    }
    expect(events.some((e) => e.type === 'FigureRaised' && e.figureId === 4)).toBe(true);
  });

  it('Agent_PlaysALargeFigure_ThroughARound', () => {
    const cs = new Map(cards());
    cs.set('warden_halveth', { ...cs.get('warden_halveth')!, size: 2 });
    cs.set('kesh_brokenchain', { ...cs.get('kesh_brokenchain')!, size: 2, abilities: [] });
    let s = createGame(flat(14, 10), cs, armies(), slots('ironbound', 'unfettered'), 3n);
    const start = { hex: s.figures.get(1)!.hex, tail: s.figures.get(1)!.tail };
    [s] = doCmd(s, assignOrders(P(0), ['0:warden_halveth', '0:warden_halveth', '0:warden_halveth']));
    [s] = doCmd(s, assignOrders(P(1), ['1:kesh_brokenchain', '1:kesh_brokenchain', '1:kesh_brokenchain']));
    const players = [new GreedyAgent(1n), new GreedyAgent(2n)];
    for (let i = 0; i < 200 && s.phase === 'Turns'; i++) {
      const p = activePlayer(s);
      [s] = doCmd(s, players[p]!.decide(viewFor(s, p), p));
      for (const f of sortedById(s.figures).filter((x) => x.tail !== null)) {
        expect(distance(f.hex, f.tail!)).toBe(1);
        expect(figureAt(s, f.tail!)).toEqual(f);
      }
    }
    expect({ hex: s.figures.get(1)!.hex, tail: s.figures.get(1)!.tail }).not.toEqual(start);
  });

  it('Agent_CarriesItsSkirmishersTowardTheEnemy', () => {
    const cs = new Map(cards());
    cs.set('kesh_brokenchain', addAbility(cs.get('kesh_brokenchain')!, {
      id: ABILITY_IDS.Carry, name: 'Haul', text: '', settings: settingsOf(['maxFigures', 2], ['cards', 'ashmark_skirmishers']),
    }));
    let s = createGame(flat(14, 10), cs, armies(), slots('ironbound', 'unfettered'), 1n);
    [s] = doCmd(s, assignOrders(P(0), ['0:warden_halveth', '0:warden_halveth', '0:warden_halveth']));
    [s] = doCmd(s, assignOrders(P(1), ['1:kesh_brokenchain', '1:kesh_brokenchain', '1:kesh_brokenchain']));
    while (activePlayer(s) !== P(1)) [s] = doCmd(s, endActivation(activePlayer(s)));
    // Kesh at (6,8) with Skirmishers either side of him; the enemy waits up at row 1.
    const at: [number, ReturnType<typeof H>][] = [[6, H(6, 8)], [7, H(1, 9)], [8, H(5, 8)], [9, H(7, 8)], [10, H(12, 9)]];
    for (const [id, h] of at) s = { ...s, figures: new Map(s.figures).set(id, { ...s.figures.get(id)!, hex: h }) };
    expect(carryEligible(s, s.figures.get(6)!).map((f) => f.id)).toEqual([8, 9]);
    const move = new GreedyAgent(1n).decide(viewFor(s, P(1)), P(1));
    if (move.type !== 'MoveFigure') throw new Error(`expected MoveFigure, got ${JSON.stringify(move)}`);
    expect(move.figureId).toBe(6);
    expect(move.carried).not.toBeNull();
    expect(move.carried!.length).toBeGreaterThan(0);
    let events: GameEvent[];
    [s, events] = doCmd(s, move);
    expect(events.filter((e) => e.type === 'FigureCarried')).toHaveLength(move.carried!.length);
  });

  it('Agent_PlacesAFeint_OnAUnitWithNoRealOrderWhenThereIsOne', () => {
    const s = twoPlayer(2n);
    for (let seed = 1n; seed <= 10n; seed++) {
      const c = new GreedyAgent(seed).decide(viewFor(s, P(1)), P(1));
      if (c.type !== 'AssignOrders') throw new Error(`expected AssignOrders, got ${JSON.stringify(c)}`);
      expect(c.feint).not.toBeNull();
      expect(s.units.get(c.feint!)!.owner).toBe(P(1));
      const idleExists = [...s.units.values()].some((u) => u.owner === P(1) && !c.unitIds.includes(u.id));
      if (idleExists) expect(c.unitIds).not.toContain(c.feint);
      expect(apply(s, c).ok).toBe(true);
    }
  });

  // C# writes the win tally to balance.txt beside the test binary; the port keeps the tally but writes no file.
  it('Smoke_200SeededAiVsAiMatches_AllTerminate', () => {
    const wins = [0, 0, 0];
    for (let seed = 1n; seed <= BigInt(seeds(200)); seed++) {
      const { final } = runMatch(twoPlayer(seed), agents(2, (i) => new GreedyAgent(seed * 10n + BigInt(i))));
      expect(final.phase).toBe('GameOver');
      const k = final.winningTeam ?? 2;
      wins[k] = wins[k]! + 1;
    }
    expect(wins.reduce((a, b) => a + b, 0)).toBe(seeds(200));
  }, MATCH_TIMEOUT);

  it('Smoke_MultiPlayer_AllTerminate', () => {
    const board = ridge();
    const cs = cards();
    const as = armies();
    for (let seed = 1n; seed <= BigInt(seeds(50)); seed++) {
      const three3 = createGame(board, cs, as, slots('ironbound', 'unfettered', 'ironbound'), seed);
      expect(runMatch(three3, agents(3)).final.phase).toBe('GameOver');
      const four = createGame(board, cs, as, slots('ironbound', 'unfettered', 'unfettered', 'ironbound'), seed);
      expect(runMatch(four, agents(4)).final.phase).toBe('GameOver');
      const teams: PlayerSlot[] = [
        { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 }, { id: P(1), team: 1, armyId: 'unfettered', startZone: 1 },
        { id: P(2), team: 0, armyId: 'unfettered', startZone: 2 }, { id: P(3), team: 1, armyId: 'ironbound', startZone: 3 },
      ];
      const twoVTwo = createGame(board, cs, as, teams, seed);
      const end = runMatch(twoVTwo, agents(4)).final;
      expect(end.phase).toBe('GameOver');
    }
    const big = eightZoneBoard();
    for (let seed = 1n; seed <= BigInt(seeds(10)); seed++) {
      const eight = createGame(big, cs, as,
        slots(...Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? 'ironbound' : 'unfettered'))), seed);
      expect(runMatch(eight, agents(8), 20000).final.phase).toBe('GameOver');
    }
  }, MATCH_TIMEOUT);

  it('Smoke_DraftedArmies_AllTerminate', { skip: DRAFTER_PENDING, timeout: MATCH_TIMEOUT }, async () => {
    const board = ridge();
    const cs = cards();
    for (let seed = 1n; seed <= BigInt(seeds(60)); seed++) {
      const as = new Map<string, Army>(armies());
      for (let i = 0; i < 2; i++) {
        const zone = board.startZones[i]!.length;
        const ids = await chooseArmy(cs, ARMY_POINT_BUDGET, zone, seed + BigInt(i * 1000));
        expect(ids.length).toBeGreaterThan(0);
        as.set(`draft-${i}`, { id: `draft-${i}`, name: `Draft ${i}`, cardIds: ids });
      }
      const start = createGame(board, cs, as, slots('draft-0', 'draft-1'), seed);
      expect(runMatch(start, agents(2, (i) => new GreedyAgent(seed * 10n + BigInt(i)))).final.phase).toBe('GameOver');
    }
  });

  // C# writes the round counts to emberfrost.txt beside the test binary; the port keeps them but writes no file.
  it('Smoke_Emberfrost_DraftedArmies_AllTerminate', { skip: DRAFTER_PENDING, timeout: MATCH_TIMEOUT }, async () => {
    const map = emberfrost();
    const cs = cards();
    const rounds: number[] = [];
    for (let seed = 1n; seed <= BigInt(seeds(30)); seed++) {
      const as = new Map<string, Army>(armies());
      for (let i = 0; i < 2; i++) {
        const zone = map.startZones[i]!.length;
        const ids = await chooseArmy(cs, ARMY_POINT_BUDGET, zone, seed + BigInt(i * 1000));
        expect(ids.length).toBeGreaterThan(0);
        as.set(`draft-${i}`, { id: `draft-${i}`, name: `Draft ${i}`, cardIds: ids });
      }
      const start = createGame(map, cs, as, slots('draft-0', 'draft-1'), seed);
      const final = runMatch(start, agents(2, (i) => new GreedyAgent(seed * 10n + BigInt(i)))).final;
      expect(final.phase).toBe('GameOver');
      rounds.push(Math.min(final.round, MAX_ROUNDS));
    }
    expect(rounds).toHaveLength(seeds(30));
  });

  it('Decision_Under1Second', () => {
    let worst = 0;
    for (let seed = 1n; seed <= BigInt(seeds(20)); seed++) {
      const timed = new Map<PlayerId, Agent>();
      for (let i = 0; i < 2; i++) timed.set(P(i), new TimedAgent(new GreedyAgent(seed + BigInt(i)), (t) => (worst = Math.max(worst, t))));
      runMatch(twoPlayer(seed), timed);
    }
    expect(worst, `slowest decision took ${worst} ms`).toBeLessThan(1000);
  }, MATCH_TIMEOUT);

  it('Agent_Mender_HoldsAWeakShotToHealAFriend', () => {
    // Orra (given Mend, already moved) has Kesh in range for a weak shot, and a wounded Halveth beside her.
    let s = twoPlayer(1n, flat(14, 10));
    [s] = allOrders(s, three('chainspeaker_orra'), three('kesh_brokenchain'));
    [s] = endUntilActive(s, P(0));
    s = { ...s, cards: new Map(s.cards).set('chainspeaker_orra', withAbility(s.cards.get('chainspeaker_orra')!, ABILITY_IDS.Mend)) };
    s = place(place(place(only(s, 1, 2, 6), 2, 4, 5), 1, 4, 6), 6, 8, 5);
    s = withMoved(s, 2);
    const unhurt = new GreedyAgent(1n).decide(viewFor(s, P(0)), P(0));
    expect(unhurt.type).toBe('AttackFigure');

    s = { ...s, figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, wounds: 1 }) };
    expect(new GreedyAgent(1n).decide(viewFor(s, P(0)), P(0))).toEqual(endActivation(P(0)));
  });

  it('Agent_BreathesDownALineOfEnemies_NotIntoFriends', () => {
    // Orra breathes a line of 3 (3 dice). East: Kesh, Vell and a skirmisher in a row. West: two of her own sentinels.
    const line = { id: ABILITY_IDS.AreaAttack, name: 'Chainfire', text: '', settings: settingsOf(['shape', 'line'], ['length', 3], ['dice', 3]) };
    let s = twoPlayer(1n, flat(14, 10));
    [s] = allOrders(s, three('chainspeaker_orra'), three('kesh_brokenchain'));
    [s] = endUntilActive(s, P(0));
    s = { ...s, cards: new Map(s.cards).set('chainspeaker_orra', { ...s.cards.get('chainspeaker_orra')!, abilities: [line] }) };
    s = only(s, 2, 3, 4, 6, 7, 8);
    for (const [id, c, r] of [[2, 5, 5], [6, 6, 5], [7, 7, 5], [8, 8, 5], [3, 4, 5], [4, 3, 5]] as const) s = place(s, id, c, r);
    s = withMoved(s, 2);
    const c = new GreedyAgent(1n).decide(viewFor(s, P(0)), P(0));
    if (c.type !== 'UseSpecialAttack') throw new Error(`expected UseSpecialAttack, got ${JSON.stringify(c)}`);
    expect(c.target).toEqual(H(6, 5));
  });

  it('Agent_FlyerCrossesAWallToReachAnEnemy', () => {
    // a row of trees down column 4; Kesh waits behind it. A flying Halveth goes straight over.
    const f = flat(14, 10);
    const tiles = new Map([...f.tiles].map(([k, t]) => [k, toOffsetOddR(t.hex)[0] === 4 ? { ...t, feature: 'Tree' as const } : t]));
    let s = halvethActing({ name: 'Tree wall', tiles, startZones: f.startZones });
    s = { ...s, cards: new Map(s.cards).set('warden_halveth', withAbility(s.cards.get('warden_halveth')!, ABILITY_IDS.Flying)) };
    s = place(place(only(s, 1, 6), 1, 2, 5), 6, 6, 5);
    const move = new GreedyAgent(1n).decide(viewFor(s, P(0)), P(0));
    if (move.type !== 'MoveFigure') throw new Error(`expected MoveFigure, got ${JSON.stringify(move)}`);
    expect(distance(move.destination, H(6, 5))).toBe(1);
  });

  it('Odds_MoreBlocksThanHits', () => {
    expect(moreBlocksThanHits(1, 1)).toBeCloseTo(0.25, 6);
    expect(moreBlocksThanHits(0, 1)).toBeCloseTo(0.5, 6);
    expect(moreBlocksThanHits(2, 0)).toBeCloseTo(0.0, 6);
    expect(moreBlocksThanHits(0, 0)).toBeCloseTo(0.0, 6);
  });

  it('[web] throws when it has nothing to do', () => {
    const s = halvethActing();
    expect(activePlayer(s)).toBe(P(0));
    expect(() => new GreedyAgent(1n).decide(viewFor(s, P(1)), P(1))).toThrow('Agent asked to act when it has nothing to do.');
  });
});
