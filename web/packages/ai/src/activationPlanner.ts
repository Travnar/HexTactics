// Ported from src/Tactics.Ai/ActivationPlanner.cs.
// Picks the next command during an activation: improve positions first, then attack, then end.
import {
  ABILITY_IDS,
  AURA_RANGE,
  COFFER_SNARE,
  type CardAbility,
  type CarriedFigure,
  type Command,
  type Figure,
  type GameState,
  type Hex,
  type MoveFigure,
  type PlayerId,
  type TurnFigure,
  type UseSpecialAttack,
  type AttackFigure,
  affects,
  areEnemies,
  attackFigure,
  burns,
  canAttack,
  cardAbility,
  cardHas,
  cardOf,
  carryEligible,
  carryMaxFigures,
  disengageStrikers,
  endActivation,
  fallDice,
  figure,
  figureAt,
  figureDistance,
  flies,
  footprint,
  hasLeap,
  heightAt,
  heightOf,
  hexEq,
  hexFromKey,
  hexKey,
  ignoresDisengage,
  isLarge,
  isPower,
  landedTail,
  livingFiguresOfUnit,
  mayAttack,
  mayUseSpecial,
  moveFigure,
  ownerOf,
  raiseFrom,
  reachable,
  sees,
  setDownHexes,
  sortedById,
  specialAttacksOf,
  specialTargets,
  tailFor,
  takeOffStrikers,
  tileAt,
  turnFigure,
  useSpecialAttack,
} from '@shackle/rules';
import {
  attackScore,
  bestAttackFrom,
  distanceToNearestEnemy,
  enemies,
  specialScore,
  terrainLoss,
  threatAt,
  withFigureAt,
} from './evaluation';
import { bestFacing, facingFor, plannedTarget, withFacing } from './facingPlanner';

export const THREAT_WEIGHT = 0.6;
export const HEIGHT_WEIGHT = 0.2;
export const APPROACH_WEIGHT = 0.15;
/** Standing on a shrine: its die or move point helps every figure on the team, so it's worth about a die. */
export const SHRINE_WEIGHT = 1.0;
/** What a bellwarden values per friendly figure within reach of its Gaol Bell. */
export const BELL_WEIGHT = 0.25;
/**
 * Ending on an unopened coffer: half the faces are shrine stones worth SHRINE_WEIGHT, two in six a salve, one in six a
 * snare. A figure the snare would destroy leaves it alone.
 */
export const COFFER_WEIGHT = 0.5;
/** A mender beside a wounded friend: the wound it heals at the end of the turn, if it doesn't attack. */
export const MEND_WEIGHT = 1.0;
export const DISENGAGE_COST = 0.5;
/** A figure brought back by Raise: about what killing one is worth, plus the wound or so it will deal later. */
export const RAISE_WEIGHT = 2.0;
export const MIN_IMPROVEMENT = 0.05;

/** C# `ActivationPlanner.Next`. */
export function nextActivationCommand(view: GameState, me: PlayerId): Command {
  const act = view.current!;
  const unit = view.units.get(act.unitId)!;
  const figures = [...livingFiguresOfUnit(view, unit)].sort((a, b) => a.id - b.id);

  // 1. Movement, only before any attack this activation.
  if (act.attacked.size === 0) {
    let bestMove: MoveFigure | null = null;
    let bestGain = MIN_IMPROVEMENT;
    for (const f of figures.filter((x) => !act.moved.has(x.id))) {
      const stay = positionValue(view, f, me);
      const leap = hasLeap(cardOf(view, f));
      const plain = reachable(view, f.id, false);
      const options = [...plain].map(([k, path]) => ({ dest: hexFromKey(k), path, useLeap: false }));
      if (leap)
        options.push(...[...reachable(view, f.id, true)].filter(([k]) => !plain.has(k))
          .map(([k, path]) => ({ dest: hexFromKey(k), path, useLeap: true })));
      // C# OrderBy(Q).ThenBy(R): a stable sort.
      options.sort((a, b) => a.dest.q - b.dest.q || a.dest.r - b.dest.r);
      for (const { dest, path, useLeap } of options) {
        // It lands facing what it means to attack, else away from the least threat.
        const fc = facingFor(view, f, dest, me, path);
        if (fc === null) continue;
        const moved = withFacing(view, f, dest, fc);
        const value = positionValue(moved, moved.figures.get(f.id)!, me) - DISENGAGE_COST * riskDice(view, f, path, fc)
          - terrainLoss(view, f, dest, isLarge(f) ? tailFor(dest, fc) : null);
        const gain = value - stay;
        if (gain > bestGain) {
          bestGain = gain;
          bestMove = moveFigure(me, f.id, dest, useLeap, null, fc);
        }
      }
    }
    if (bestMove !== null) return withLoad(view, bestMove, me);

    // 1b. A figure that isn't moving may turn in place: to attack something better, or to face a threat.
    for (const f of figures.filter((x) => !act.moved.has(x.id))) {
      const turn = turnFor(view, f, me);
      if (turn !== null) return turn;
    }
  }

  // 2. Best attack available now.
  let bestAttack: AttackFigure | null = null;
  let bestScore = 0;
  for (const f of figures)
    for (const t of enemies(view, me)) { // already in ascending id order (C# OrderBy(t => t.Id))
      if (!mayAttack(view, f, t) || !canAttack(view, f, t)) continue;
      const score = attackScore(view, f, t) - (act.attacked.has(f.id) ? 0 : mendValue(view, f));
      if (score > bestScore) {
        bestScore = score;
        bestAttack = attackFigure(me, f.id, t.id);
      }
    }
  // 2b. A special attack, if one beats the best attack (it uses up all the figure's attacks).
  let bestSpecial: UseSpecialAttack | null = null;
  for (const f of figures.filter((x) => mayUseSpecial(view, x)))
    for (const ability of specialAttacksOf(cardOf(view, f)))
      for (const target of specialTargets(view, f, ability)) {
        const score = (isPower(ability) ? powerScore(view, f, ability, target, me) : specialScore(view, f, ability, target, me))
          - mendValue(view, f);
        if (score > bestScore) {
          bestScore = score;
          bestSpecial = useSpecialAttack(me, f.id, ability.id, target);
        }
      }
  if (bestSpecial !== null) return bestSpecial;
  if (bestAttack !== null) return bestAttack;

  // 3. Nothing worth doing.
  return endActivation(me);
}

/**
 * Whether a figure that isn't moving should turn in place, and which way (see `bestFacing`): when turning lets it
 * attack something worth more than its best attack now, after what a large figure's pivot costs (disengage strikes it
 * draws, lava under the swung tail); or when an enemy that could reach it next turn stands behind it and some facing
 * leaves less threat behind at no such cost. Null to stay as it is.
 */
export function turnFor(s: GameState, f: Figure, me: PlayerId): TurnFigure | null {
  let current: Figure | null = null;
  let now = 0;
  for (const e of enemies(s, me)) {
    if (mayAttack(s, f, e) && canAttack(s, f, e)) {
      const sc = attackScore(s, f, e);
      if (sc > now) {
        current = e;
        now = sc;
      }
    }
  }

  const wanted = plannedTarget(s, f, f.hex, me);
  if (wanted !== null && (current === null || wanted.id !== current.id)) {
    const toward = bestFacing(s, f, f.hex, wanted, me);
    if (toward !== null && toward !== f.facing) {
      const turned = withFigureAt(s, f.id, f.hex, isLarge(f) ? tailFor(f.hex, toward) : null, toward);
      const tf = turned.figures.get(f.id)!;
      if (canAttack(turned, tf, wanted) && mayAttack(turned, tf, wanted)
        && attackScore(turned, tf, wanted) - pivotCost(s, f, toward) > now)
        return turnFigure(me, f.id, toward);
    }
  }

  const threatBehind = enemies(s, me).some((e) => figureDistance(e, f) <= cardOf(s, e).move + 1 && !sees(s, f, e));
  if (threatBehind) {
    const safer = bestFacing(s, f, f.hex, current, me);
    if (safer !== null && safer !== f.facing && pivotCost(s, f, safer) === 0) return turnFigure(me, f.id, safer);
  }
  return null;
}

/**
 * What turning a large figure in place to `facing` risks: DISENGAGE_COST per strike the pivot draws, plus any lava under
 * the swung tail. 0 for a figure on one hex.
 */
function pivotCost(s: GameState, f: Figure, facing: number): number {
  if (f.tail === null) return 0;
  const old = f.tail;
  const swung = tailFor(f.hex, facing);
  const strikes = ignoresDisengage(cardOf(s, f)) ? 0 : disengageStrikers(s, f, [f.hex, old], [f.hex, swung]).length;
  return DISENGAGE_COST * strikes + (burns(s, f, swung) ? terrainLoss(s, f, f.hex, swung) : 0);
}

/**
 * What a board-changing power is worth: for Blink and Exchange, how much better the figures it moves stand afterwards
 * (less any lava wound); for Raise, RAISE_WEIGHT plus how well the raised figure would stand.
 */
function powerScore(s: GameState, f: Figure, ability: CardAbility, target: Hex, me: PlayerId): number {
  switch (ability.id) {
    case ABILITY_IDS.Blink: {
      const moved = withFigureAt(s, f.id, target);
      return positionValue(moved, moved.figures.get(f.id)!, me) - positionValue(s, f, me) - terrainLoss(s, f, target);
    }
    case ABILITY_IDS.Exchange: {
      const other = figureAt(s, target)!;
      const swapped = withFigureAt(withFigureAt(s, f.id, target), other.id, f.hex);
      return positionValue(swapped, swapped.figures.get(f.id)!, me) + positionValue(swapped, swapped.figures.get(other.id)!, me)
        - positionValue(s, f, me) - positionValue(s, other, me)
        - terrainLoss(s, f, target) - terrainLoss(s, other, f.hex);
    }
    case ABILITY_IDS.Raise: {
      const unitId = raiseFrom(s, f);
      if (unitId === null) return 0; // C# `case Raise when RaiseFrom(...) is { }` falls to the default
      const id = s.units.get(unitId)!.figureIds.find((i) => !s.figures.has(i))!;
      const raised = { ...s, figures: new Map(s.figures).set(id, figure(id, unitId, target, 0)) };
      return RAISE_WEIGHT + 0.1 * positionValue(raised, raised.figures.get(id)!, me);
    }
    default:
      return 0;
  }
}

/**
 * A carrier's move with its load: every figure it may carry that can be set down nearer an enemy than it stands now,
 * each on the free hex beside the destination that is nearest an enemy (ties to the lower (q, r)).
 */
function withLoad(s: GameState, move: MoveFigure, me: PlayerId): MoveFigure {
  const carrier = s.figures.get(move.figureId)!;
  const carry = cardAbility(cardOf(s, carrier), ABILITY_IDS.Carry);
  if (carry === null) return move;
  const load: CarriedFigure[] = [];
  for (const f of carryEligible(s, carrier)) {
    if (load.length >= carryMaxFigures(carry)) break;
    const lifted = new Set([...load.map((c) => c.figureId), f.id]);
    const taken = load.map((c) => c.setDown);
    const now = distanceToNearestEnemy(s, f.hex, me);
    const best = setDownHexes(s, carrier, move.destination, f, lifted, taken)
      .filter((h) => distanceToNearestEnemy(s, h, me) < now)
      .sort((a, b) => distanceToNearestEnemy(s, a, me) - distanceToNearestEnemy(s, b, me) || a.q - b.q || a.r - b.r)[0] ?? null;
    if (best !== null) load.push({ figureId: f.id, setDown: best });
  }
  return load.length === 0 ? move : { ...move, carried: load };
}

function positionValue(s: GameState, f: Figure, me: PlayerId): number {
  const card = cardOf(s, f);
  return bestAttackFrom(s, f, me)
    - THREAT_WEIGHT * threatAt(s, f, me)
    + HEIGHT_WEIGHT * heightOf(s, f)
    - APPROACH_WEIGHT * distanceToNearestEnemy(s, f.hex, me)
    + SHRINE_WEIGHT * footprint(f).filter((h) => {
      const t = tileAt(s.board, h);
      return t !== undefined && t.shrine !== 'None';
    }).length
    + (footprint(f).some((h) => s.coffers.has(hexKey(h))) && card.life - f.wounds > COFFER_SNARE ? COFFER_WEIGHT : 0)
    + (cardHas(card, ABILITY_IDS.GaolBell) ? BELL_WEIGHT * bellReach(s, f) : 0)
    + mendValue(s, f);
}

/** What a figure with Mend would heal where it stands: MEND_WEIGHT if a friend beside it is wounded. */
const mendValue = (s: GameState, f: Figure): number =>
  cardHas(cardOf(s, f), ABILITY_IDS.Mend)
  && sortedById(s.figures).some((o) => o.id !== f.id && o.wounds > 0 && figureDistance(o, f) === 1 && !areEnemies(s, ownerOf(s, o), ownerOf(s, f)))
    ? MEND_WEIGHT : 0;

/** Friendly figures, other than the bellwarden, within reach of its bell. */
const bellReach = (s: GameState, bell: Figure): number =>
  sortedById(s.figures).filter((o) => o.id !== bell.id && !areEnemies(s, ownerOf(s, o), ownerOf(s, bell)) && figureDistance(o, bell) <= AURA_RANGE
    && affects(cardAbility(cardOf(s, bell), ABILITY_IDS.GaolBell)!.settings, cardOf(s, o))).length;

/**
 * Dice the move risks along its path: one per disengage strike (a large figure's landing pivot to `facing` included),
 * plus fall dice for hard landings.
 */
function riskDice(s: GameState, f: Figure, path: readonly Hex[], facing: number): number {
  const strikes = !ignoresDisengage(cardOf(s, f));
  if (flies(cardOf(s, f))) // flyers never fall, and only take-off strikes count
    return strikes && path.length > 0 ? takeOffStrikers(s, f, path[path.length - 1]!, landedTail(s, f, path, facing)).length : 0;
  let n = 0;
  let at = f.hex;
  let tail = f.tail;
  for (const step of path) {
    if (strikes)
      n += disengageStrikers(s, f, tail !== null ? [at, tail] : [at], tail === null ? [step] : [step, at]).length;
    n += fallDice(heightAt(s, at), heightAt(s, step));
    if (tail !== null) tail = at;
    at = step;
  }
  if (strikes && tail !== null) {
    const endTail = tailFor(at, facing);
    if (!hexEq(endTail, tail)) n += disengageStrikers(s, f, [at, tail], [at, endTail]).length;
  }
  return n;
}
