import { describe, expect, it } from 'vitest';
import {
  type CofferFace, type Figure, type GameEvent, type GameState, type Hex, type PlayerId, DIRECTIONS, cardOf, flies, fromOffsetOddR, hexAdd, toward,
} from '@shackle/rules';
import { P, flat, place, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { PACING, paced, scaled } from '../src/playback/pacing';
import { type Step, timeline } from '../src/playback/timeline';

/** A small figure that walks (no flier, no tail) for each seat, standing side by side in the middle of a flat board. */
function setUp(): { s: GameState; mine: Figure; theirs: Figure } {
  let s = twoPlayer(1n, flat(14, 10));
  const walker = (p: number): Figure =>
    [...s.figures.values()].find((f) => s.units.get(f.unitId)!.owner === P(p) && f.tail === null && !flies(cardOf(s, f)))!;
  const a = walker(0), b = walker(1);
  s = place(s, a.id, 5, 4);
  s = place(s, b.id, hexAdd(s.figures.get(a.id)!.hex, DIRECTIONS[0]!));
  return { s, mine: s.figures.get(a.id)!, theirs: s.figures.get(b.id)! };
}

const kinds = (steps: readonly Step[]): string[] => steps.map((x) => x.kind);

describe('timeline', () => {
  it('a move of three hexes makes three hops', () => {
    const { s, mine } = setUp();
    const path: Hex[] = [1, 2, 3].map((k) => hexAdd(mine.hex, { q: -DIRECTIONS[0]!.q * k, r: -DIRECTIONS[0]!.r * k }));
    const steps = timeline([{ type: 'FigureMoved', figureId: mine.id, path }], s, P(0));
    const hops = steps.filter((x) => x.kind === 'hop');
    expect(hops).toHaveLength(3);
    expect(hops.map((h) => h.kind === 'hop' && h.path[1])).toEqual(path);
    expect(hops.every((h) => h.durationSec === PACING.HOP_PER_HEX && h.sound === 'place')).toBe(true);
    // walk at the start, idle at the end
    expect(kinds(steps)[0]).toBe('anim');
    expect(kinds(steps).at(-1)).toBe('anim');
  });

  it('an attack makes lunge, dice, result and wound steps in order', () => {
    const { s, mine, theirs } = setUp();
    const events: GameEvent[] = [
      { type: 'AttackResolved', attackerId: mine.id, targetId: theirs.id, attackFaces: ['Blade', 'Blade'], defenseFaces: ['Shield'], wounds: 1 },
      { type: 'FigureWounded', figureId: theirs.id, wounds: 1, remainingLife: 3 },
    ];
    const steps = timeline(events, s, P(0));
    expect(kinds(steps).filter((k) => ['lunge', 'projectile', 'dice', 'result', 'wound'].includes(k)))
      .toEqual(['lunge', 'dice', 'result', 'wound']);
    const dice = steps.find((x) => x.kind === 'dice')!;
    expect(dice.kind === 'dice' && dice.dice).toMatchObject({
      mode: 'combat', attack: ['Blade', 'Blade'], defense: ['Shield'], wounds: 1, defenderMine: false,
    });
    expect(steps.find((x) => x.kind === 'result')!.log).toMatch(/attacks .*: 1 wound\(s\)\.$/);
    const wound = steps.find((x) => x.kind === 'wound')!;
    expect(wound.kind === 'wound' && wound.float?.text).toBe('-1');
    expect(wound.sound).toBe('hit');
  });

  it('a ranged attack shoots instead of lunging, and a miss shows Blocked', () => {
    const { s: s0, mine, theirs } = setUp();
    const s = place(s0, theirs.id, fromOffsetOddR(10, 4));
    const steps = timeline([
      { type: 'AttackResolved', attackerId: mine.id, targetId: theirs.id, attackFaces: ['Blank'], defenseFaces: ['Shield'], wounds: 0 },
    ], s, P(1));
    expect(kinds(steps)).toContain('projectile');
    expect(kinds(steps)).not.toContain('lunge');
    const result = steps.find((x) => x.kind === 'result')!;
    expect(result.kind === 'result' && result.float?.text).toBe('Blocked');
    expect(result.sound).toBe('knock');
    // seat 1 defends: its figure waits for the defense click
    const dice = steps.find((x) => x.kind === 'dice')!;
    expect(dice.kind === 'dice' && dice.dice.mode === 'combat' && dice.dice.defenderMine).toBe(true);
  });

  it('a destroyed figure topples after its wound', () => {
    const { s, mine, theirs } = setUp();
    const steps = timeline([
      { type: 'AttackResolved', attackerId: mine.id, targetId: theirs.id, attackFaces: ['Blade'], defenseFaces: [], wounds: 1 },
      { type: 'FigureWounded', figureId: theirs.id, wounds: 1, remainingLife: 0 },
      { type: 'FigureDestroyed', figureId: theirs.id },
    ], s, P(0));
    const k = kinds(steps);
    expect(k.indexOf('topple')).toBeGreaterThan(k.indexOf('wound'));
    const topple = steps.find((x) => x.kind === 'topple')!;
    expect(topple.sound).toBe('wood');
    // it falls away from the one who struck it
    expect(topple.kind === 'topple' && topple.from).toEqual(mine.hex);
    // no defense dice: shown as no defense roll
    const dice = steps.find((x) => x.kind === 'dice')!;
    expect(dice.kind === 'dice' && dice.dice.mode === 'combat' && dice.dice.defense).toBeNull();
  });

  it('every event type in events.ts produces at least one step', () => {
    const { s, mine, theirs } = setUp();
    const near = hexAdd(mine.hex, DIRECTIONS[3]!);
    const sample = {
      OrdersCommitted: { type: 'OrdersCommitted', player: P(0) },
      InitiativeRolled: { type: 'InitiativeRolled', rolls: new Map([[P(0), 12], [P(1), 5]]), turnOrder: [P(0), P(1)] },
      TurnStarted: { type: 'TurnStarted', player: P(0), orderIndex: 0, unitId: mine.unitId },
      TurnSkipped: { type: 'TurnSkipped', player: P(1), orderIndex: 1, unitId: theirs.unitId },
      FigureMoved: { type: 'FigureMoved', figureId: mine.id, path: [near] },
      FigureTurned: { type: 'FigureTurned', figureId: mine.id, facing: 2, tail: null },
      SpiteStruck: { type: 'SpiteStruck', defenderId: theirs.id, attackerId: mine.id, wounds: 1 },
      DisengageStruck: { type: 'DisengageStruck', strikerId: theirs.id, moverId: mine.id, faces: ['Blade'], wounds: 1 },
      AttackResolved: { type: 'AttackResolved', attackerId: mine.id, targetId: theirs.id, attackFaces: ['Blade'], defenseFaces: ['Blank'], wounds: 1 },
      FigureMended: { type: 'FigureMended', healerId: mine.id, figureId: mine.id, healed: 1, remainingLife: 4 },
      SpecialAttackResolved: {
        type: 'SpecialAttackResolved', attackerId: mine.id, abilityId: 'x', abilityName: 'Firestorm', target: theirs.hex,
        area: [theirs.hex], attackFaces: ['Blade'], hits: [{ targetId: theirs.id, defenseFaces: ['Blank'], wounds: 1 }],
      },
      OmenRolled: { type: 'OmenRolled', figureId: mine.id, abilityId: 'x', abilityName: 'Foresight', roll: 14, needed: 10, success: true },
      FigureWounded: { type: 'FigureWounded', figureId: theirs.id, wounds: 1, remainingLife: 2 },
      FigureDestroyed: { type: 'FigureDestroyed', figureId: theirs.id },
      FigureFell: { type: 'FigureFell', figureId: mine.id, at: mine.hex, levels: 3, faces: ['Blade', 'Blank'], wounds: 1 },
      ShrineClaimed: { type: 'ShrineClaimed', figureId: mine.id, at: mine.hex, shrine: 'Ember' },
      FigurePulled: { type: 'FigurePulled', figureId: mine.id, from: mine.hex, to: near },
      CofferOpened: { type: 'CofferOpened', figureId: mine.id, at: mine.hex, face: 'Salve' },
      FiguresSwapped: { type: 'FiguresSwapped', figureId: mine.id, otherId: theirs.id, from: mine.hex, to: theirs.hex },
      FigureBlinked: { type: 'FigureBlinked', figureId: mine.id, from: mine.hex, to: near },
      FigureRaised: { type: 'FigureRaised', raiserId: mine.id, figureId: theirs.id, unitId: theirs.unitId, at: near },
      FigureCarried: { type: 'FigureCarried', carrierId: theirs.id, figureId: mine.id, from: mine.hex, to: near },
      FigureHealed: { type: 'FigureHealed', figureId: mine.id, healed: 2, remainingLife: 5 },
      TerrainWounded: { type: 'TerrainWounded', figureId: mine.id, terrain: 'Lava' },
      PlayerEliminated: { type: 'PlayerEliminated', player: P(1) },
      RoundEnded: { type: 'RoundEnded', round: 2 },
      GameEnded: { type: 'GameEnded', winningTeam: 0, isDraw: false },
    } satisfies { [K in GameEvent['type']]: Extract<GameEvent, { type: K }> };
    for (const [type, e] of Object.entries(sample)) {
      const steps = timeline([e as GameEvent], s, P(0));
      expect(steps.length, type).toBeGreaterThan(0);
      expect(steps.every((x) => x.event === 0), type).toBe(true);
    }
    // banners, as the brief lists them
    for (const type of ['TurnStarted', 'TurnSkipped', 'RoundEnded', 'PlayerEliminated', 'GameEnded'] as const)
      expect(kinds(timeline([sample[type]], s, P(0))), type).toContain('banner');
    // Godot's log lines
    expect(timeline([sample.TurnStarted], s, P(0)).map((x) => x.log).filter(Boolean)).toEqual(['P1 reveals Order I.']);
    expect(timeline([sample.RoundEnded], s, P(0)).find((x) => x.log)!.log).toBe('Round 2 ends.');
    expect(timeline([sample.InitiativeRolled], s, P(0)).find((x) => x.log)!.log).toBe('Initiative: P1 (12), P2 (5)');
    // the initiative line waits for the roll, so it doesn't tell you the result before you roll
    expect(kinds(timeline([sample.InitiativeRolled], s, P(0)))).toEqual(['dice', 'log']);
    // only a roll the viewer is in is theirs to throw
    const initiative = (me: PlayerId | null) => {
      const d = timeline([sample.InitiativeRolled], s, me).find((x) => x.kind === 'dice')!;
      return d.kind === 'dice' && d.dice.mode === 'initiative' ? d.dice.mine : null;
    };
    expect([initiative(P(0)), initiative(P(2)), initiative(null)]).toEqual([true, false, false]);
    // a coffer's shrine stone makes the step say which shrine the hex becomes
    const coffer = (face: CofferFace) => timeline([{ ...sample.CofferOpened, face } as GameEvent], s, P(0)).find((x) => x.kind === 'coffer');
    expect([coffer('Ember'), coffer('Salve')].map((x) => (x?.kind === 'coffer' ? x.shrine : null))).toEqual(['Ember', 'None']);
    expect(timeline([sample.GameEnded], s, P(0)).find((x) => x.kind === 'banner')!.sound).toBe('victory');
    expect(timeline([sample.GameEnded], s, P(1)).find((x) => x.kind === 'banner')!.sound).toBe('defeat');
  });

  it('a turn banner names the unit and reveals its marker', () => {
    const { s, mine } = setUp();
    const banner = timeline([{ type: 'TurnStarted', player: P(0), orderIndex: 1, unitId: mine.unitId }], s, P(0))
      .find((x) => x.kind === 'banner')!;
    expect(banner.kind === 'banner' && banner.text).toMatch(/^Your turn — Order II: /);
    expect(banner.kind === 'banner' && banner.reveal).toEqual({ player: P(0), orderIndex: 1, skipped: false, unitId: mine.unitId });
    expect(banner.durationSec).toBe(PACING.BANNER);
  });

  it('a flier rises, glides one hex at a time and lands', () => {
    const { s: s0, mine } = setUp();
    // Its unit fields the Gallows Kite, a flier, for this test.
    const unit = s0.units.get(mine.unitId)!;
    const s: GameState = { ...s0, units: new Map(s0.units).set(unit.id, { ...unit, cardId: 'gallows_kite' }) };
    expect(flies(cardOf(s, mine))).toBe(true);
    const path = [1, 2].map((k) => hexAdd(mine.hex, { q: DIRECTIONS[1]!.q * k, r: DIRECTIONS[1]!.r * k }));
    const steps = timeline([{ type: 'FigureMoved', figureId: mine.id, path }], s, P(0));
    const glides = steps.filter((x) => x.kind === 'glide');
    expect(glides.map((g) => g.kind === 'glide' && g.phase)).toEqual(['up', 'across', 'across', 'down']);
    expect(kinds(steps)).not.toContain('hop');
    expect(glides.at(-1)!.sound).toBe('place');
  });

  it('a raised figure faces as the rules stand it, away from its raiser', () => {
    const { s, mine, theirs } = setUp();
    const at = hexAdd(mine.hex, DIRECTIONS[3]!);
    const raise = timeline([{ type: 'FigureRaised', raiserId: mine.id, figureId: 99, unitId: theirs.unitId, at }], s, P(0))
      .find((x) => x.kind === 'raise')!;
    expect(raise.kind === 'raise' && raise.facing).toBe(toward(mine.hex, at));
  });

  it('writes no line for a figure that is not on the table, as Godot', () => {
    const { s } = setUp();
    const h = fromOffsetOddR(1, 1);
    for (const e of [
      { type: 'FigureDestroyed', figureId: 999 },
      { type: 'FigurePulled', figureId: 999, from: h, to: h },
      { type: 'FigureBlinked', figureId: 999, from: h, to: h },
      { type: 'FigureCarried', carrierId: 999, figureId: 999, from: h, to: h },
    ] as GameEvent[]) {
      const steps = timeline([e], s, P(0));
      expect(steps.length, e.type).toBeGreaterThan(0);
      expect(steps.filter((x) => x.log !== undefined), e.type).toEqual([]);
    }
  });

  it('durations halve at game speed 2', () => {
    const one = paced(1), two = paced(2);
    for (const k of Object.keys(PACING) as (keyof typeof PACING)[]) expect(two[k]).toBeCloseTo(one[k] / 2, 10);
    expect(scaled(PACING.HOP_PER_HEX, 2)).toBeCloseTo(0.11, 10);
    // never under the floor, even at absurd speeds or a zero speed
    expect(scaled(PACING.HOP_PER_HEX, 1000)).toBe(0.01);
    expect(scaled(PACING.TURN, 0)).toBeGreaterThan(0);
  });
});
