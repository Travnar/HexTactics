import { describe, expect, it } from 'vitest';
import { type GameState, assignOrders, createGame, endActivation, activePlayer, viewFor } from '@shackle/rules';
import { doCmd } from '../../../packages/rules/test/helpers/driver';
import { armies, cards, flat, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { OrderDraft } from '../src/match/orders';
import { cardTokens, hiddenMarkers, unitMarkers } from '../src/ui/cardMarkers';

const names = (p: number): string => `Seat ${p}`;
const faces = (view: GameState, me: number, unitId: string, draft: OrderDraft | null = null): string[] =>
  unitMarkers(view, me, view.units.get(unitId)!, draft, names).map((m) => `${m.face}:${m.state}${m.ally ? `@${m.ally}` : ''}`);

describe('card markers', () => {
  it('shows your draft while you place orders, with slots you can pick up', () => {
    const view = viewFor(twoPlayer(1n, flat(14, 10)), 0);
    const draft = OrderDraft.empty(0).placeOn(view, 1).placeOn(view, 3).placeOn(view, 1).placeOn(view, 3);
    const m = unitMarkers(view, 0, view.units.get('0:warden_halveth')!, draft, names);
    expect(m).toEqual([{ face: 'I', state: 'pending', slot: 0 }, { face: 'III', state: 'pending', slot: 2 }]);
    expect(faces(view, 0, '0:gaol_sentinels', draft)).toEqual(['II:pending', 'F:pending']);
    // Another player's view of the same table shows none of it.
    expect(faces(viewFor(twoPlayer(1n, flat(14, 10)), 1), 1, '0:warden_halveth')).toEqual([]);
  });

  it('marks the order being played, and the ones before it as played', () => {
    let s = twoPlayer(1n, flat(14, 10));
    [s] = doCmd(s, assignOrders(0, ['0:warden_halveth', '0:warden_halveth', '0:gaol_sentinels'], '0:chainspeaker_orra'));
    [s] = doCmd(s, assignOrders(1, ['1:kesh_brokenchain', '1:kesh_brokenchain', '1:kesh_brokenchain']));
    while (activePlayer(s) !== 0 || s.turnIndex < s.turnOrder.length) [s] = doCmd(s, endActivation(activePlayer(s)));
    const view = viewFor(s, 0);
    expect(faces(view, 0, '0:warden_halveth')).toEqual(['I:played', 'II:playing']);
    expect(faces(view, 0, '0:gaol_sentinels')).toEqual(['III:pending']);
    expect(faces(view, 0, '0:chainspeaker_orra')).toEqual(['F:pending']);
    // The opponent: their orders already played are revealed on the card; the rest are only counted, face down.
    const theirs = view.turnOrder[0] === 1 ? ['I:played', 'II:played'] : ['I:played'];
    expect(faces(view, 0, '1:kesh_brokenchain')).toEqual(theirs);
    expect(hiddenMarkers(view, 0, 1)).toBe(3 - theirs.length);
    expect(hiddenMarkers(view, 0, 0)).toBe(0);
  });

  it('shows an ally’s markers face up with the ally’s name, and an enemy’s only as a count', () => {
    let s = createGame(flat(14, 10, 3), cards(), armies(), [
      { id: 0, team: 0, armyId: 'ironbound', startZone: 0 },
      { id: 1, team: 0, armyId: 'unfettered', startZone: 1 },
      { id: 2, team: 1, armyId: 'unfettered', startZone: 2 },
    ], 1n);
    [s] = doCmd(s, assignOrders(1, ['1:kesh_brokenchain', '1:vell_thornwise', '1:kesh_brokenchain'], '1:ashmark_skirmishers'));
    [s] = doCmd(s, assignOrders(2, ['2:kesh_brokenchain', '2:kesh_brokenchain', '2:kesh_brokenchain'], '2:vell_thornwise'));
    const view = viewFor(s, 0);
    expect(faces(view, 0, '1:kesh_brokenchain')).toEqual(['I:pending@Seat 1', 'III:pending@Seat 1']);
    expect(faces(view, 0, '1:ashmark_skirmishers')).toEqual(['F:pending@Seat 1']);
    expect(faces(view, 0, '2:kesh_brokenchain')).toEqual([]);
    expect(faces(view, 0, '2:vell_thornwise')).toEqual([]);
    expect(hiddenMarkers(view, 0, 2)).toBe(3);
    expect(hiddenMarkers(view, 0, 1)).toBe(0);
  });

  it('reads life, wounds, figures and fallen from the unit as it stands', () => {
    const s = twoPlayer(1n, flat(14, 10));
    const hero = s.units.get('0:warden_halveth')!;
    const squad = s.units.get('0:gaol_sentinels')!;
    const wounded: GameState = { ...s, figures: new Map(s.figures).set(1, { ...s.figures.get(1)!, wounds: 2 }) };
    expect(cardTokens(wounded, hero)).toEqual({ life: [3, 5], wounds: 2, figures: [1, 1], fallen: false });
    const figures = new Map(s.figures);
    figures.delete(squad.figureIds[0]!);
    const n = s.cards.get(squad.cardId)!.figureCount;
    expect(cardTokens({ ...s, figures }, squad)).toEqual({ life: [n - 1, n], wounds: 0, figures: [n - 1, n], fallen: false });
    const gone = new Map(s.figures);
    gone.delete(1);
    expect(cardTokens({ ...s, figures: gone }, hero)).toEqual({ life: [0, 5], wounds: 0, figures: [0, 1], fallen: true });
  });
});
