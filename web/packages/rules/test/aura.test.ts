// Ported from tests/Tactics.Rules.Tests/AuraTests.cs
import { describe, expect, it } from 'vitest';
import { attackModifiers, defenseDice, defenseModifiers } from '../src/combat';
import { AURA_BONUS } from '../src/constants';
import type { DiceModifier } from '../src/diceModifier';
import { createGame } from '../src/gameSetup';
import { type GameState, type PlayerSlot, livingFigures } from '../src/gameState';
import { ABILITY_IDS, cardHas, withAbility } from '../src/unitCard';
import { P, armies, cards, flat, only, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Orra is given the Gaol Bell for these tests.
const withBell = (s: GameState): GameState => ({
  ...s,
  cards: new Map(s.cards).set('chainspeaker_orra', withAbility(s.cards.get('chainspeaker_orra')!, ABILITY_IDS.GaolBell, 'Gaol Bell')),
});

const game = (): GameState => withBell(twoPlayer(1n, flat(14, 10)));

const fig = (s: GameState, id: number) => s.figures.get(id)!;

/** C# `SingleOrDefault`: the one Gaol Bell modifier, or null (more than one fails). */
function bell(s: GameState, attacker: number, defender: number): DiceModifier | null {
  const found = defenseModifiers(s, fig(s, attacker), fig(s, defender)).filter((m) => m.kind === 'Ability' && m.abilityName === 'Gaol Bell');
  expect(found.length).toBeLessThanOrEqual(1);
  return found[0] ?? null;
}

describe('AuraTests', () => {
  it('RealCard_BellwardenMaud_RingsTheBell', () => {
    const card = cards().get('bellwarden_maud')!;
    expect(cardHas(card, ABILITY_IDS.GaolBell)).toBe(true);
    expect(card.faction).toBe('Ironbound');
  });

  it.each([
    [1, true],
    [2, true],
    [3, false],
  ])('FriendWithinTwo_RollsAnExtraDefenseDie(%i, %s)', (distance, helped) => {
    const s = place(place(place(only(game(), 1, 2, 6), 2, 3, 5), 1, 3 + distance, 5), 6, 4 + distance, 5);
    const b = bell(s, 6, 1);
    expect(b !== null).toBe(helped);
    if (helped) expect(b!.dice).toBe(AURA_BONUS);
  });

  it('TheBellwarden_DoesNotHelpHerself', () => {
    const s = place(place(only(game(), 2, 6), 2, 3, 5), 6, 4, 5);
    expect(bell(s, 6, 2)).toBeNull();
  });

  it('Enemies_GetNothing', () => {
    const s = place(place(place(only(game(), 2, 6, 7), 2, 3, 5), 6, 4, 5), 7, 5, 5);
    expect(bell(s, 7, 6)).toBeNull();
  });

  it('Attack_IsUnchanged', () => {
    const s = place(place(place(only(game(), 1, 2, 6), 2, 3, 5), 1, 4, 5), 6, 5, 5);
    expect(attackModifiers(s, fig(s, 1), fig(s, 6)).some((m) => m.abilityName === 'Gaol Bell')).toBe(false);
  });

  it('DefenseDice_CountTheBell', () => {
    const s = place(place(place(only(game(), 1, 2, 6), 2, 3, 5), 1, 4, 5), 6, 5, 5);
    const figures = new Map(s.figures);
    figures.delete(2);
    const without = defenseDice({ ...s, figures }, fig(s, 6), fig(s, 1));
    expect(defenseDice(s, fig(s, 6), fig(s, 1))).toBe(without + AURA_BONUS);
  });

  it('Teammate_IsHelped_InATeamGame', () => {
    // seats 0 and 2 share a team; seat 2's figure stands beside the bellwarden
    const slots: PlayerSlot[] = [
      { id: P(0), team: 0, armyId: 'ironbound', startZone: 0 },
      { id: P(1), team: 1, armyId: 'unfettered', startZone: 1 },
      { id: P(2), team: 0, armyId: 'unfettered', startZone: 2 },
    ];
    let s = withBell(createGame(flat(14, 10, 3), cards(), armies(), slots, 1n));
    const ally = livingFigures(s, P(2))[0]!;
    const foe = livingFigures(s, P(1))[0]!;
    s = place(place(place(s, 2, 3, 5), ally.id, 4, 5), foe.id, 5, 5);
    expect(bell(s, foe.id, ally.id)).not.toBeNull();
  });

  it('TwoBells_DoNotStack', () => {
    // Halveth also rings a bell; Sentinel 3 stands within two of both
    let s = game();
    s = { ...s, cards: new Map(s.cards).set('warden_halveth', withAbility(s.cards.get('warden_halveth')!, ABILITY_IDS.GaolBell, 'Gaol Bell')) };
    s = place(place(place(place(only(s, 1, 2, 3, 6), 2, 3, 5), 1, 5, 5), 3, 4, 5), 6, 4, 6);
    expect(defenseModifiers(s, fig(s, 6), fig(s, 3)).filter((m) => m.abilityName === 'Gaol Bell').reduce((a, m) => a + m.dice, 0)).toBe(AURA_BONUS);
  });

  it('ADeadBellwarden_RingsNoMore', () => {
    let s = place(place(place(only(game(), 1, 2, 6), 2, 3, 5), 1, 4, 5), 6, 5, 5);
    const figures = new Map(s.figures);
    figures.delete(2);
    s = { ...s, figures };
    expect(bell(s, 6, 1)).toBeNull();
  });
});
