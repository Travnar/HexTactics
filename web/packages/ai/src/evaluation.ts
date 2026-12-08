// Ported from src/Tactics.Ai/Evaluation.cs.
// Shared scoring helpers. Everything uses expectations, never the (scrubbed) RNG. Sums add their terms in the C# order.
import {
  ABILITY_IDS,
  AURA_BONUS,
  BEHIND_BONUS_DICE,
  type CardAbility,
  type Figure,
  type GameState,
  HEIGHT_BONUS_DICE,
  type Hex,
  LAVA_WOUNDS,
  OMEN_DIE_SIDES,
  type PlayerId,
  SPITE_WOUNDS,
  areEnemies,
  attackDice,
  bellFor,
  burns,
  canAttack,
  cardAbility,
  cardHas,
  cardOf,
  defenseDice,
  figureAt,
  figureDistance,
  figureDistanceToHex,
  footingDefense,
  heightOf,
  ignoresHeightDefense,
  isBehind,
  isLarge,
  omenChance,
  ownerOf,
  settingsInt,
  sortedById,
  specialAttacksOf,
  specialTargets,
  specialVictims,
} from '@shackle/rules';
import { moreBlocksThanHits, oddsAgainst } from './odds';

export const KILL_BONUS = 1.0;

export const remainingLife = (s: GameState, f: Figure): number => cardOf(s, f).life - f.wounds;

/** Value of attacking now: expected wounds (capped) plus a bonus for the kill chance. */
export function attackScore(s: GameState, attacker: Figure, target: Figure): number {
  const atk = attackDice(s, attacker, target);
  const def = defenseDice(s, attacker, target);
  const { expected: e, kill } = oddsAgainst(atk, def, remainingLife(s, target));
  let score = (e + KILL_BONUS * kill) * wardLeft(s, target);
  if (cardHas(cardOf(s, target), ABILITY_IDS.Spite) && figureDistance(attacker, target) === 1) {
    // Spite: the attacker may be wounded back, and destroyed if that's its last life
    const p = moreBlocksThanHits(atk, def);
    score -= p * (Math.min(SPITE_WOUNDS, remainingLife(s, attacker)) + (SPITE_WOUNDS >= remainingLife(s, attacker) ? KILL_BONUS : 0));
  }
  return score;
}

/** The share of wounds that get through the target's Omen Ward: 1 without one. */
export function wardLeft(s: GameState, target: Figure): number {
  const ward = cardAbility(cardOf(s, target), ABILITY_IDS.OmenWard);
  return ward !== null ? 1 - omenChance(settingsInt(ward.settings, 'needed', OMEN_DIE_SIDES)) : 1;
}

/**
 * Value of a special attack aimed at `target`: for each figure hit, its expected wounds plus the kill bonus, added for
 * enemies and taken away for friends (an area attack hits both). An omen strike is its chance times the wounds (capped
 * at the target's life) plus the kill bonus when those wounds destroy it.
 */
export function specialScore(s: GameState, attacker: Figure, ability: CardAbility, target: Hex, me: PlayerId): number {
  let score = 0;
  if (ability.id === ABILITY_IDS.OmenStrike) {
    const victim = figureAt(s, target);
    if (victim === null) return 0;
    const wounds = settingsInt(ability.settings, 'wounds', 0);
    const life = remainingLife(s, victim);
    const p = omenChance(settingsInt(ability.settings, 'needed', OMEN_DIE_SIDES));
    return p * (Math.min(wounds, life) + (wounds >= life ? KILL_BONUS : 0)) * wardLeft(s, victim);
  }
  const dice = settingsInt(ability.settings, 'dice', 0);
  for (const v of specialVictims(s, attacker, ability, target)) {
    const { expected: e, kill } = oddsAgainst(dice, defenseDice(s, attacker, v), remainingLife(s, v));
    const value = (e + KILL_BONUS * kill) * wardLeft(s, v);
    score += areEnemies(s, ownerOf(s, v), me) ? value : -value;
  }
  return score;
}

/**
 * What ending a move on `dest` costs the figure through the ground itself: on lava, one certain wound (capped at its
 * remaining life), plus KILL_BONUS when that wound destroys it, the same weighting `attackScore` gives a kill. Works for
 * any path, with or without Leap. A large figure burns once whether its head, its `tail` or both stand on lava.
 */
export function terrainLoss(s: GameState, f: Figure, dest: Hex, tail: Hex | null = null): number {
  if (!burns(s, f, dest) && !(tail !== null && burns(s, f, tail))) return 0;
  const life = remainingLife(s, f);
  return Math.min(LAVA_WOUNDS, life) + (LAVA_WOUNDS >= life ? KILL_BONUS : 0);
}

/** The enemies of `me`, in ascending id order (C# `s.Figures.Values.Where(...)`). */
export const enemies = (s: GameState, me: PlayerId): Figure[] =>
  sortedById(s.figures).filter((f) => areEnemies(s, ownerOf(s, f), me));

export function bestAttackFrom(s: GameState, f: Figure, me: PlayerId): number {
  let best = 0;
  for (const e of enemies(s, me))
    if (canAttack(s, f, e)) best = Math.max(best, attackScore(s, f, e));
  for (const ability of specialAttacksOf(cardOf(s, f))) {
    const reach = settingsInt(ability.settings, 'radius', 0);
    const foes = enemies(s, me);
    for (const target of specialTargets(s, f, ability))
      if (foes.some((e) => figureDistanceToHex(e, target) <= reach + settingsInt(ability.settings, 'length', 0)))
        best = Math.max(best, specialScore(s, f, ability, target, me));
  }
  return best;
}

/**
 * Rough danger at the figure's hex: expected wounds from each enemy that could plausibly reach it next turn, with the
 * from-behind die for an enemy the figure doesn't see.
 */
export function threatAt(s: GameState, f: Figure, me: PlayerId): number {
  let threat = 0;
  const card = cardOf(s, f);
  const life = remainingLife(s, f);
  for (const e of enemies(s, me)) {
    const ec = cardOf(s, e);
    if (figureDistance(e, f) > ec.move + ec.range) continue;
    const atk = ec.attack + (heightOf(s, e) > heightOf(s, f) ? HEIGHT_BONUS_DICE : 0)
      + (isBehind(s, e, f) ? BEHIND_BONUS_DICE : 0);
    const heightDie = heightOf(s, f) > heightOf(s, e) && !ignoresHeightDefense(ec);
    const def = Math.max(0, card.defense + (heightDie ? HEIGHT_BONUS_DICE : 0)
      + footingDefense(s, f.hex) + (bellFor(s, f) !== null ? AURA_BONUS : 0));
    threat += oddsAgainst(atk, def, life).expected;
  }
  return threat;
}

/** C# int.MaxValue, the "no enemy" sentinel. */
const INT_MAX = 2147483647;

export function distanceToNearestEnemy(s: GameState, h: Hex, me: PlayerId): number {
  let best = INT_MAX;
  for (const e of enemies(s, me)) best = Math.min(best, figureDistanceToHex(e, h));
  return best === INT_MAX ? 0 : best;
}

/**
 * The state with the figure's head moved to `h`; a large figure's tail to `tail` (or left where it is when null);
 * facing `facing` when given. Copies `figures` into a new Map, so the rules' per-map memos key on the new map.
 */
export function withFigureAt(s: GameState, figureId: number, h: Hex, tail: Hex | null = null, facing: number | null = null): GameState {
  const f = s.figures.get(figureId)!;
  return {
    ...s,
    figures: new Map(s.figures).set(figureId, { ...f, hex: h, tail: isLarge(f) ? tail ?? f.tail : null, facing: facing ?? f.facing }),
  };
}
