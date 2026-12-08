// Ported from tests/Tactics.Rules.Tests/UndermineTests.cs
import { describe, expect, it } from 'vitest';
import { attackModifiers, defenseDice, defenseModifiers } from '../src/combat';
import { AURA_BONUS } from '../src/constants';
import { type GameState, cardOf } from '../src/gameState';
import { ABILITY_IDS, cardHas, withAbility } from '../src/unitCard';
import { cards, flat, place, twoPlayer } from './helpers/testGames';

// 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Column 5 stands one level up.
function game(unit = 'warden_halveth'): GameState {
  const s = twoPlayer(1n, flat(14, 10, 2, (c) => (c === 5 ? 1 : 0)));
  return { ...s, cards: new Map(s.cards).set(unit, withAbility(s.cards.get(unit)!, ABILITY_IDS.Undermine, 'Undermine')) };
}

const fig = (s: GameState, id: number) => s.figures.get(id)!;

describe('UndermineTests', () => {
  it('RealCard_RampartHammers_Undermine', () => {
    const card = cards().get('rampart_hammers')!;
    expect(cardHas(card, ABILITY_IDS.Undermine)).toBe(true);
    expect(card.kind).toBe('Squad');
    expect(card.faction).toBe('Ironbound');
  });

  it('DefenderUpHigh_GetsNoHeightDie_AgainstAnUnderminer', () => {
    const s = place(place(game(), 1, 4, 5), 6, 5, 5);
    const mods = defenseModifiers(s, fig(s, 1), fig(s, 6));
    expect(mods.some((m) => m.kind === 'HigherGround')).toBe(false);
    expect(defenseDice(s, fig(s, 1), fig(s, 6))).toBe(cardOf(s, fig(s, 6)).defense);
  });

  it('OtherAttackers_StillFaceTheHeightDie', () => {
    const s = place(place(game(), 3, 4, 5), 6, 5, 5);
    expect(defenseModifiers(s, fig(s, 3), fig(s, 6)).some((m) => m.kind === 'HigherGround')).toBe(true);
  });

  it('TheUnderminersOwnHeight_StillHelpsItsAttack_AndItsDefense', () => {
    const s = place(place(game(), 1, 5, 5), 6, 6, 5);
    expect(attackModifiers(s, fig(s, 1), fig(s, 6)).some((m) => m.kind === 'HigherGround')).toBe(true);
    expect(defenseModifiers(s, fig(s, 6), fig(s, 1)).some((m) => m.kind === 'HigherGround')).toBe(true);
  });

  it('OtherDefenseDice_StillCount', () => {
    // Kesh up high on ice-free ground, beside a bellwarden teammate: the bell die stays, only the height die goes.
    let s = game();
    s = { ...s, cards: new Map(s.cards).set('vell_thornwise', withAbility(s.cards.get('vell_thornwise')!, ABILITY_IDS.GaolBell, 'Gaol Bell')) };
    s = place(place(place(s, 1, 4, 5), 6, 5, 5), 7, 5, 4);
    const mods = defenseModifiers(s, fig(s, 1), fig(s, 6));
    expect(mods.some((m) => m.kind === 'HigherGround')).toBe(false);
    expect(mods.some((m) => m.kind === 'Ability' && m.dice === AURA_BONUS)).toBe(true);
  });
});
