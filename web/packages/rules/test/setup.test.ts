// Ported from tests/Tactics.Rules.Tests/SetupTests.cs
// Deviation: Cards_MatchSpecTable reads the carry ability's "cards" setting inline, since Carrying.Cards is not ported yet.
import { describe, expect, it } from 'vitest';
import type { Board, Tile } from '../src/board';
import { tile } from '../src/board';
import { MAX_PLAYERS } from '../src/constants';
import { ArgumentException } from '../src/errors';
import { toward } from '../src/facings';
import { boardCenter, createGame, unitId, copyOf } from '../src/gameSetup';
import {
  activeOrderIndex, activePlayer, areEnemies, cardOf, figureAt, isEliminated, livingFigures, remainingLifeOfTeam,
  type GameState, type PlayerSlot,
} from '../src/gameState';
import { hex, hexEq, hexKey } from '../src/hex';
import { ABILITY_IDS, get, has, settingsInt, settingsText } from '../src/unitCard';
import { sortedById } from '../src/util';
import { P, armies, cards, fig, flat, ridge, slots, twoPlayer } from './helpers/testGames';

describe('SetupTests', () => {
  it('Cards_MatchSpecTable', () => {
    const c = cards();
    expect(c.size).toBe(23);
    expect(c.get('old_tether')!.size).toBe(2);
    expect(settingsInt(get(c.get('ossery_linkbinder')!, ABILITY_IDS.Exchange)!.settings, 'range', 0)).toBe(4);
    expect(settingsInt(get(c.get('tamsin_slipchain')!, ABILITY_IDS.Blink)!.settings, 'range', 0)).toBe(4);
    expect(has(c.get('vessa_ashwhisper')!, ABILITY_IDS.Raise)).toBe(true);
    const carryCards = settingsText(get(c.get('brakka_haulbreaker')!, ABILITY_IDS.Carry)!.settings, 'cards', '')
      .split(',').map((x) => x.trim()).filter((x) => x.length > 0);
    expect(carryCards).toEqual(['ashmark_skirmishers']);
    const kesh = c.get('kesh_brokenchain')!;
    expect([kesh.life, kesh.move, kesh.range, kesh.attack, kesh.defense, kesh.climb]).toEqual([6, 5, 1, 4, 2, 2]);
    expect(has(kesh, 'leap')).toBe(true);
    const sk = c.get('ashmark_skirmishers')!;
    expect(sk.kind).toBe('Squad');
    expect(sk.figureCount).toBe(3);
    expect(sk.range).toBe(4);
    expect(sk.life).toBe(1);
    expect(sk.visualId).toBe('ashmark_skirmishers');
  });

  it('Setup_FacesEveryFigureTowardTheBoardCenter', () => {
    const s = twoPlayer();
    const center = boardCenter(s.board);
    for (const f of s.figures.values()) expect(f.facing).toBe(toward(f.hex, center));
    expect([...s.figures.values()].some((f) => f.facing !== 0)).toBe(true);
  });

  it('Armies_Load', () => {
    expect(armies().get('ironbound')!.cardIds).toEqual(['warden_halveth', 'chainspeaker_orra', 'gaol_sentinels']);
  });

  it('Setup_PlacesAllFiguresInOwnStartZone', () => {
    const s = twoPlayer();
    expect(s.figures.size).toBe(10);
    expect(new Set([...s.figures.values()].map((f) => hexKey(f.hex))).size).toBe(10);
    for (const f of s.figures.values()) {
      const owner = s.units.get(f.unitId)!.owner;
      expect(s.board.startZones[owner]!.some((h) => hexEq(h, f.hex))).toBe(true);
    }
    expect(s.round).toBe(1);
    expect(s.phase).toBe('AssignOrders');
    expect(Math.min(...s.figures.keys())).toBe(1);
  });

  it('Setup_UnitIdsIncludeSeat', () => {
    const s = twoPlayer();
    expect(s.units.has('0:warden_halveth')).toBe(true);
    expect(s.units.has('1:ashmark_skirmishers')).toBe(true);
    expect(s.units.get('1:ashmark_skirmishers')!.figureIds.length).toBe(3);
  });

  it('Setup_IsDeterministic', () => {
    const a = twoPlayer(77n);
    const b = twoPlayer(77n);
    expect(a.rng).toEqual(b.rng);
    expect(sortedById(a.figures)).toEqual(sortedById(b.figures));
  });

  it('ActivePlayer_CyclesTurnOrderPerOrderIndex', () => {
    let s = createGame(flat(10, 6, 3), cards(), armies(), slots('ironbound', 'unfettered', 'ironbound'), 3n);
    s = { ...s, turnOrder: [P(2), P(0), P(1)] };
    const at = (i: number): GameState => ({ ...s, turnIndex: i });
    const idx = Array.from({ length: 9 }, (_, i) => i);
    expect(idx.map((i) => activePlayer(at(i)))).toEqual([2, 0, 1, 2, 0, 1, 2, 0, 1]);
    expect(idx.map((i) => activeOrderIndex(at(i)))).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
  });

  it('Setup_RejectsSingleTeamOrBadPlayerCount', () => {
    const board8 = flat(10, 8, 8);
    expect(() => createGame(board8, cards(), armies(), slots('ironbound'), 1n)).toThrow(ArgumentException);
    const oneTeam: PlayerSlot[] = [
      { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 },
      { id: P(1), team: 0, armyId: 'unfettered', startZone: 1 },
    ];
    expect(() => createGame(board8, cards(), armies(), oneTeam, 1n)).toThrow(ArgumentException);
    const nine: PlayerSlot[] = Array.from({ length: MAX_PLAYERS + 1 }, (_, i) => ({ id: P(i), team: i, armyId: 'ironbound', startZone: i % 8 }));
    expect(() => createGame(board8, cards(), armies(), nine, 1n)).toThrow(ArgumentException);
    const eight = slots(...Array<string>(8).fill('unfettered'));
    const s = createGame(board8, cards(), armies(), eight, 1n);
    expect(s.figures.size).toBe(8 * 5);
  });

  it('Setup_RejectsSharedStartZone', () => {
    const shared: PlayerSlot[] = [
      { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 },
      { id: P(1), team: 1, armyId: 'unfettered', startZone: 0 },
    ];
    expect(() => createGame(ridge(), cards(), armies(), shared, 1n)).toThrow(ArgumentException);
  });

  it('Helpers_TeamsAndLife', () => {
    const s = twoPlayer();
    expect(areEnemies(s, P(0), P(1))).toBe(true);
    expect(areEnemies(s, P(0), P(0))).toBe(false);
    expect(remainingLifeOfTeam(s, 0)).toBe(5 + 4 + 3);
    expect(isEliminated(s, P(0))).toBe(false);
    const halveth = fig(s, '0:warden_halveth');
    expect(cardOf(s, halveth).name).toBe('Warden Halveth');
    expect(figureAt(s, halveth.hex)).toEqual(halveth);
  });

  // ---- tests this port adds ----

  it('[web] figure order: figures are listed by ascending id however the map was built', () => {
    const s = createGame(flat(12, 10, 3), cards(), armies(), slots('ironbound', 'unfettered', 'ironbound'), 4n);
    const reversed = new Map([...s.figures].sort((a, b) => b[0] - a[0]));
    expect([...reversed.keys()]).toEqual([...s.figures.keys()].sort((a, b) => b - a)); // really inserted in descending order
    const r: GameState = { ...s, figures: reversed };
    for (const p of [0, 1, 2]) {
      const ids = livingFigures(r, P(p)).map((f) => f.id);
      expect(ids.length).toBeGreaterThan(0);
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
      expect(ids).toEqual(livingFigures(s, P(p)).map((f) => f.id));
    }
    expect(figureAt(r, hex(-50, -50))).toBeNull();
  });

  it('[web] figureAt returns the lowest-id figure when two share a hex, whatever the insertion order', () => {
    const s = twoPlayer();
    const f1 = s.figures.get(1)!;
    const f2 = { ...s.figures.get(2)!, hex: f1.hex };
    const m = new Map([[2, f2], [1, f1]]);
    expect(figureAt({ ...s, figures: m }, f1.hex)!.id).toBe(1);
    expect(figureAt({ ...s, figures: new Map([[1, f1], [2, f2]]) }, f1.hex)!.id).toBe(1);
  });

  it('[web] board center rounds half to even', () => {
    const board = (...hexes: [number, number][]): Board => ({
      name: 'T',
      tiles: new Map<string, Tile>(hexes.map(([q, r]) => [hexKey(hex(q, r)), tile(hex(q, r), 0, 'Ground')] as const)),
      startZones: [],
    });
    expect(boardCenter(board([0, 0], [1, 0]))).toEqual(hex(0, 0)); // mean q 0.5 -> 0
    expect(boardCenter(board([1, 0], [2, 0]))).toEqual(hex(2, 0)); // 1.5 -> 2
    expect(boardCenter(board([-1, 0], [-2, 0]))).toEqual(hex(-2, 0)); // -1.5 -> -2
    expect(boardCenter(board([0, 1], [0, 2]))).toEqual(hex(0, 2)); // mean r 1.5 -> 2
    expect(boardCenter(board([0, 2], [0, 3]))).toEqual(hex(0, 2)); // 2.5 -> 2
  });

  it('[web] unitId and copyOf', () => {
    expect(unitId(0, 'gaol_sentinels')).toBe('0:gaol_sentinels');
    expect(unitId(0, 'gaol_sentinels', 2)).toBe('0:gaol_sentinels#2');
    expect(copyOf('0:gaol_sentinels#2')).toBe(2);
    expect(copyOf('0:gaol_sentinels')).toBe(1);
    expect(copyOf('0:x#oops')).toBe(1);
  });

  it('[web] a large figure gets its tail directly behind its head in the start zone', () => {
    const s = createGame(flat(14, 10), cards(), armies(), slots('ironbound', 'unfettered'), 1n);
    // find any large figure in any shipped army: build one with old_tether
    const a = new Map(armies()).set('big', { id: 'big', name: 'Big', cardIds: ['old_tether'] });
    const g = createGame(flat(14, 10), cards(), a, slots('big', 'unfettered'), 1n);
    const f = fig(g, '0:old_tether');
    expect(f.tail).not.toBeNull();
    expect(hexEq(f.tail!, { q: f.hex.q - [1, 1, 0, -1, -1, 0][f.facing]!, r: f.hex.r - [0, -1, -1, 0, 1, 1][f.facing]! })).toBe(true);
    expect(s.figures.size).toBe(10);
  });
});
