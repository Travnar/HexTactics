// Ported from src/Tactics.Rules/Combat.cs.
import { attackBonuses, bellFor, defenseBonuses, ignoresHeightDefense } from './abilities';
import { tileAt } from './board';
import { AURA_BONUS, BEHIND_BONUS_DICE, HEIGHT_BONUS_DICE, ICE_DEFENSE_PENALTY } from './constants';
import { type DiceModifier, diceModifier } from './diceModifier';
import { isBehind, sees } from './facings';
import { type Figure, type GameState, areEnemies, cardOf, figureDistance, footprint, heightAt, heightOf, ownerOf } from './gameState';
import { type Hex, distance } from './hex';
import { sightBetween } from './lineOfSight';
import { shrineBonus } from './shrines';
import { ABILITY_IDS, cardAbility } from './unitCard';

export function canAttack(s: GameState, attacker: Figure, target: Figure): boolean {
  if (attacker.id === target.id) return false;
  if (!areEnemies(s, ownerOf(s, attacker), ownerOf(s, target))) return false;
  if (!sees(s, attacker, target)) return false;
  const card = cardOf(s, attacker);
  // A large figure attacks from, and is attacked at, either of its hexes.
  if (card.range <= 1)
    return footprint(attacker).some((a) => footprint(target).some((t) =>
      distance(a, t) === 1 && Math.abs(heightAt(s, a) - heightAt(s, t)) <= 1 + card.climb));
  return figureDistance(attacker, target) <= card.range && sightBetween(s, attacker, target);
}

/**
 * Where each attack die comes from: base, then higher ground, then from behind (the target doesn't see the attacker),
 * then the attacker's ability bonus, then held Ember shrines.
 */
export function attackModifiers(s: GameState, attacker: Figure, target: Figure): DiceModifier[] {
  const card = cardOf(s, attacker);
  const mods = [diceModifier('Base', card.attack)];
  if (heightOf(s, attacker) > heightOf(s, target)) mods.push(diceModifier('HigherGround', HEIGHT_BONUS_DICE));
  if (isBehind(s, attacker, target)) mods.push(diceModifier('Behind', BEHIND_BONUS_DICE));
  for (const { name, dice } of attackBonuses(s, attacker, target)) mods.push(diceModifier('Ability', dice, name));
  const ember = shrineBonus(s, ownerOf(s, attacker), 'Ember');
  if (ember > 0) mods.push(diceModifier('Shrine', ember, null, 'Ember'));
  return mods;
}

/**
 * Where each defense die comes from: base, then higher ground (not against Undermine), then the defender's ability
 * bonus, then ice underfoot (negative). `defenseDice` is their sum, never below 0.
 */
export function defenseModifiers(s: GameState, attacker: Figure, defender: Figure): DiceModifier[] {
  const card = cardOf(s, defender);
  const mods = [diceModifier('Base', card.defense)];
  if (heightOf(s, defender) > heightOf(s, attacker) && !ignoresHeightDefense(cardOf(s, attacker)))
    mods.push(diceModifier('HigherGround', HEIGHT_BONUS_DICE));
  for (const { name, dice } of defenseBonuses(s, attacker, defender)) mods.push(diceModifier('Ability', dice, name));
  const bell = bellFor(s, defender);
  if (bell !== null) mods.push(diceModifier('Ability', AURA_BONUS, cardAbility(cardOf(s, bell), ABILITY_IDS.GaolBell)!.name));
  const iron = shrineBonus(s, ownerOf(s, defender), 'Iron');
  if (iron > 0) mods.push(diceModifier('Shrine', iron, null, 'Iron'));
  const footing = footingDefense(s, defender.hex);
  if (footing !== 0) mods.push(diceModifier('Terrain', footing));
  return mods;
}

/** Defense dice a figure standing on `h` gains or loses from the ground: -1 on ice, else 0. */
export const footingDefense = (s: GameState, h: Hex): number => (tileAt(s.board, h)?.terrain === 'Ice' ? -ICE_DEFENSE_PENALTY : 0);

export const attackDice = (s: GameState, attacker: Figure, target: Figure): number =>
  attackModifiers(s, attacker, target).reduce((sum, m) => sum + m.dice, 0);

export const defenseDice = (s: GameState, attacker: Figure, defender: Figure): number =>
  Math.max(0, defenseModifiers(s, attacker, defender).reduce((sum, m) => sum + m.dice, 0));

export const wounds = (blades: number, shields: number): number => Math.max(0, blades - shields);
