// Ported from src/Tactics.Rules/Abilities.cs. The ability id constants live in unitCard.ts as ABILITY_IDS.
// Unit abilities: a card lists any number of them; every rule here asks `cardHas(card, id)`. All are passive or automatic
// except Leap, a flag on MoveFigure.
import { tileAt } from './board';
import { openIfOnCoffer } from './coffers';
import { AURA_RANGE } from './constants';
import { type DieFace, blades, shields } from './dice';
import type { GameEvent } from './events';
import {
  type Activation,
  type Figure,
  type GameState,
  areEnemies,
  cardOf,
  figureAt,
  figureDistance,
  figureDistanceToHex,
  heightOf,
  livingFiguresOfUnit,
  ownerOf,
} from './gameState';
import { burnIfOnLava } from './gameRules';
import { type Hex, neighbors } from './hex';
import { claimIfOnShrine } from './shrines';
import { ABILITY_IDS, type AbilitySettings, type UnitCard, cardAbility, cardHas, settingsHas, settingsText } from './unitCard';
import { sortedById } from './util';

/** One ability's dice, named as on its card (the C# `(string Name, int Dice)` tuple). */
export type AbilityDice = { readonly name: string; readonly dice: number };

/** Undermine: higher ground gives a defender no extra die against this figure's attacks. */
export const ignoresHeightDefense = (attacker: UnitCard): boolean => cardHas(attacker, ABILITY_IDS.Undermine);

/** The attacker's own ability dice against this target, one entry per ability that gives any, named as on its card. */
export function attackBonuses(s: GameState, attacker: Figure, target: Figure): readonly AbilityDice[] {
  const result: AbilityDice[] = [];
  for (const a of cardOf(s, attacker).abilities) {
    const act = s.current;
    if (a.id === ABILITY_IDS.Volley && act !== null && act.unitId === attacker.unitId
      && act.attackedTargets.has(target.id) && !act.attacked.has(attacker.id))
      result.push({ name: a.name, dice: 1 });
  }
  return result;
}

/** The defender's own ability dice against this attacker, one entry per ability that gives any, named as on its card. */
export function defenseBonuses(s: GameState, _attacker: Figure, defender: Figure): readonly AbilityDice[] {
  const result: AbilityDice[] = [];
  for (const a of cardOf(s, defender).abilities) {
    let dice = 0;
    switch (a.id) {
      case ABILITY_IDS.HoldFast:
        dice = holdsFast(s, defender) ? 1 : 0;
        break;
      case ABILITY_IDS.ShieldWall:
        dice = sortedById(s.figures).some((f) => f.id !== defender.id && f.unitId === defender.unitId && figureDistance(f, defender) === 1) ? 1 : 0;
        break;
    }
    if (dice > 0) result.push({ name: a.name, dice });
  }
  return result;
}

export const attackBonus = (s: GameState, attacker: Figure, target: Figure): number =>
  attackBonuses(s, attacker, target).reduce((sum, b) => sum + b.dice, 0);

export const defenseBonus = (s: GameState, attacker: Figure, defender: Figure): number =>
  defenseBonuses(s, attacker, defender).reduce((sum, b) => sum + b.dice, 0);

/** Hold Fast: the defender stands higher than every enemy beside it (and has at least one). */
function holdsFast(s: GameState, defender: Figure): boolean {
  const owner = ownerOf(s, defender);
  const h = heightOf(s, defender);
  const adjacentEnemies = sortedById(s.figures)
    .filter((e) => figureDistance(e, defender) === 1 && areEnemies(s, ownerOf(s, e), owner));
  return adjacentEnemies.length > 0 && adjacentEnemies.every((e) => heightOf(s, e) < h);
}

/**
 * Mend: when its unit's turn ends, each figure with Mend that made no attack this turn heals MEND_HEAL wound from one
 * friendly (same team) figure beside it, never itself: the most wounded, ties to the lowest figure number. Returns the
 * (healer, patient) pairs in healer order.
 */
export function mends(s: GameState): readonly { readonly healer: Figure; readonly patient: Figure }[] {
  const result: { healer: Figure; patient: Figure }[] = [];
  const act = s.current;
  if (act === null || !s.units.has(act.unitId)) return result;
  const healed = new Set<number>();
  const healers = [...livingFiguresOfUnit(s, s.units.get(act.unitId)!)].sort((a, b) => a.id - b.id);
  for (const healer of healers) {
    if (!cardHas(cardOf(s, healer), ABILITY_IDS.Mend) || act.attacked.has(healer.id)) continue;
    const owner = ownerOf(s, healer);
    const patient = sortedById(s.figures)
      .filter((f) => f.id !== healer.id && f.wounds > 0 && !healed.has(f.id) && figureDistance(f, healer) === 1
        && !areEnemies(s, ownerOf(s, f), owner))
      .sort((a, b) => b.wounds - a.wounds || a.id - b.id)[0];
    if (patient === undefined) continue;
    healed.add(patient.id);
    result.push({ healer, patient });
  }
  return result;
}

/** Whether an ability's optional "kin" and "calling" settings let it reach a figure of this card. */
export const affects = (settings: AbilitySettings, card: UnitCard): boolean =>
  (!settingsHas(settings, 'kin') || settingsText(settings, 'kin', '') === card.kin)
  && (!settingsHas(settings, 'calling') || settingsText(settings, 'calling', '') === card.calling);

/**
 * The Gaol Bell: the living bellwarden nearest the defender (other than the defender itself) whose team is the
 * defender's, who stands within AURA_RANGE, and whose bell covers the defender's kin and calling (a bell with a "kin" or
 * "calling" setting rings only for those), or null. One is enough; bells don't stack.
 */
export function bellFor(s: GameState, defender: Figure): Figure | null {
  const owner = ownerOf(s, defender);
  return sortedById(s.figures)
    .filter((f) => {
      if (f.id === defender.id) return false;
      const bell = cardAbility(cardOf(s, f), ABILITY_IDS.GaolBell);
      return bell !== null && !areEnemies(s, ownerOf(s, f), owner) && affects(bell.settings, cardOf(s, defender));
    })
    .filter((f) => figureDistance(f, defender) <= AURA_RANGE)
    .sort((a, b) => figureDistance(a, defender) - figureDistance(b, defender) || a.id - b.id)[0] ?? null;
}

/**
 * Spite: after a melee attack (attacker beside the defender) on a defender with Spite, if the defense rolled more blocks
 * than the attack rolled hits, the attacker takes SPITE_WOUNDS.
 */
export const provokes = (s: GameState, attacker: Figure, defender: Figure, attack: readonly DieFace[], defense: readonly DieFace[]): boolean =>
  cardHas(cardOf(s, defender), ABILITY_IDS.Spite) && figureDistance(attacker, defender) === 1 && shields(defense) > blades(attack);

export const ignoresDisengage = (c: UnitCard): boolean => cardHas(c, ABILITY_IDS.SlipAway);

/** Whether figures of the card see every hex, not only the half in front of them (Watchful). */
export const seesAllRound = (c: UnitCard): boolean => cardHas(c, ABILITY_IDS.Watchful);

export const hasLeap = (c: UnitCard): boolean => cardHas(c, ABILITY_IDS.Leap);

/** How many attacks the figure may make in one activation: two with Twin Quarrels (at different targets), else one. */
export const attacksPerActivation = (c: UnitCard): number => (cardHas(c, ABILITY_IDS.TwinShot) ? 2 : 1);

/** Whether the figure has an attack left this activation. */
export const hasAttackLeft = (act: Activation, attacker: Figure, card: UnitCard): boolean =>
  !act.specials.has(attacker.id) && act.shots.filter((x) => x.attackerId === attacker.id).length < attacksPerActivation(card);

/** Whether the figure may attack this target now: it has an attack left and hasn't attacked this target yet. */
export function mayAttack(s: GameState, attacker: Figure, target: Figure): boolean {
  const act = s.current;
  return act !== null && hasAttackLeft(act, attacker, cardOf(s, attacker))
    && !act.shots.some((x) => x.attackerId === attacker.id && x.targetId === target.id);
}

/** Emberwalk: lava never burns the figure, whether it ends a move there or is pulled there. */
export const walksOnEmbers = (c: UnitCard): boolean => cardHas(c, ABILITY_IDS.Emberwalk);

/**
 * Flying: the figure moves over height, water, figures and terrain pieces; every step costs 1 and it never falls.
 * It still can't end on a figure or a terrain piece, and only enemies beside where it takes off strike it.
 */
export const flies = (c: UnitCard): boolean => cardHas(c, ABILITY_IDS.Flying);

/**
 * Where Drag Down pulls the target: the open neighbor of the target's hex that is closest to the attacker (and strictly
 * closer than the target is now); a hex holding a feature is never open. Ties break by lower (q, r). Null if none or not
 * applicable.
 */
export function dragDownDestination(s: GameState, attacker: Figure, target: Figure): Hex | null {
  const card = cardOf(s, attacker);
  // A large figure is too heavy to drag.
  if (!cardHas(card, ABILITY_IDS.DragDown) || card.range <= 1 || target.tail !== null) return null;
  const now = figureDistanceToHex(attacker, target.hex);
  return neighbors(target.hex)
    .filter((n) => {
      const t = tileAt(s.board, n);
      return t !== undefined && t.feature === 'None' && figureAt(s, n) === null && figureDistanceToHex(attacker, n) < now;
    })
    .sort((a, b) => figureDistanceToHex(attacker, a) - figureDistanceToHex(attacker, b) || a.q - b.q || a.r - b.r)[0] ?? null;
}

/** Runs after an attack that wounded a target that survived. A pull onto lava burns the target. */
export function afterWoundingAttack(s: GameState, attacker: Figure, target: Figure, events: GameEvent[]): GameState {
  const to = dragDownDestination(s, attacker, target);
  if (to === null) return s;
  events.push({ type: 'FigurePulled', figureId: target.id, from: target.hex, to });
  s = { ...s, figures: new Map(s.figures).set(target.id, { ...target, hex: to }) };
  s = burnIfOnLava(s, target.id, events);
  s = openIfOnCoffer(s, target.id, events);
  return claimIfOnShrine(s, target.id, events);
}
