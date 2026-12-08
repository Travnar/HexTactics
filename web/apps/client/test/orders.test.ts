import { describe, expect, it } from 'vitest';
import { type GameState, apply, viewFor } from '@shackle/rules';
import { flat, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { FEINT_SLOT, ORDER_SLOTS, OrderDraft, markerLabel } from '../src/match/orders';

const view = (): GameState => viewFor(twoPlayer(1n, flat(14, 10)), 0);

describe('OrderDraft', () => {
  it('order draft needs I, II, III and a Feint before it sends', () => {
    const v = view();
    let d = OrderDraft.empty(0);
    expect(ORDER_SLOTS).toBe(4);
    for (const id of [1, 2, 3]) {
      d = d.placeOn(v, id);
      expect(d.toCommand()).toBeNull();
    }
    d = d.placeOn(v, 1);
    expect(d.complete).toBe(true);
    const c = d.toCommand()!;
    expect(c).toEqual({ type: 'AssignOrders', player: 0, unitIds: ['0:warden_halveth', '0:chainspeaker_orra', '0:gaol_sentinels'], feint: '0:warden_halveth' });
    expect(apply(v, c).ok).toBe(true);
  });

  it('lets one unit take more than one marker', () => {
    const v = view();
    let d = OrderDraft.empty(0);
    for (let k = 0; k < 4; k++) d = d.placeOn(v, 1);
    expect(d.slotsOnFigure(1)).toEqual([0, 1, 2, 3]);
    expect(d.toCommand()!.unitIds).toEqual(['0:warden_halveth', '0:warden_halveth', '0:warden_halveth']);
  });

  it('places only on your own living figures', () => {
    const v = view();
    const d = OrderDraft.empty(0);
    expect(d.placeOn(v, 6)).toBe(d); // an enemy
    expect(d.placeOn(v, 999)).toBe(d); // no such figure
  });

  it('a picked marker comes off and goes where clicked next', () => {
    const v = view();
    let d = OrderDraft.empty(0).placeOn(v, 1).placeOn(v, 2);
    d = d.pick(0);
    expect(d.at(0)).toBeNull();
    expect(d.picked).toBe(0);
    d = d.placeOn(v, 3);
    expect(d.at(0)).toEqual({ unitId: '0:gaol_sentinels', figureId: 3 });
    expect(d.picked).toBeNull();
    // Every slot full and nothing picked: nothing changes.
    d = d.placeOn(v, 1).placeOn(v, 1);
    expect(d.placeOn(v, 2)).toBe(d);
    // A dropped card takes the marker on its unit's first living figure.
    expect(d.placeOnUnit(v, FEINT_SLOT, '0:gaol_sentinels').at(FEINT_SLOT)).toEqual({ unitId: '0:gaol_sentinels', figureId: 3 });
  });

  it('moves markers off a destroyed figure to its unit\u2019s heir', () => {
    const v = view();
    let d = OrderDraft.empty(0).placeOn(v, 3).placeOn(v, 3);
    d = d.moveOff(3, 4);
    expect(d.slotsOnFigure(4)).toEqual([0, 1]);
    expect(d.moveOff(4, null)).toEqual(d);
  });

  it('labels the markers I, II, III and F', () => {
    expect([0, 1, 2, 3].map(markerLabel)).toEqual(['I', 'II', 'III', 'F']);
  });
});
