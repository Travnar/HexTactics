// Ported from src/Tactics.Rules/Carrying.cs.
// Carry: a carrier that moves may take up to "maxFigures" of its owner's figures from the listed "cards" with it, each one
// beside it before the move, and set each down beside its destination. Carried figures take no disengage strikes and
// keep their own move and attack.
import { tileAt } from './board';
import { openIfOnCoffer } from './coffers';
import type { CarriedFigure } from './commands';
import type { GameEvent } from './events';
import { type Figure, type GameState, cardOf, figureAt, heightAt, isLarge, ownerOf } from './gameState';
import { type Hex, distance, hexEq, hexKey, neighbors } from './hex';
import { claimIfOnShrine } from './shrines';
import { ABILITY_IDS, type CardAbility, cardAbility, settingsInt, settingsText } from './unitCard';
import { sortedById } from './util';

/** The card ids a carry ability may take, from its comma-separated "cards" setting (C# `Carrying.Cards`). */
export const carryCards = (carry: CardAbility): string[] =>
  settingsText(carry.settings, 'cards', '').split(',').map((x) => x.trim()).filter((x) => x.length > 0);

/** C# `Carrying.MaxFigures`. */
export const carryMaxFigures = (carry: CardAbility): number => settingsInt(carry.settings, 'maxFigures', 0);

/** The figures `carrier` could take on a move from where it stands now, lowest id first (C# `Carrying.Eligible`). */
export function carryEligible(s: GameState, carrier: Figure): Figure[] {
  const carry = cardAbility(cardOf(s, carrier), ABILITY_IDS.Carry);
  if (carry === null) return [];
  const cards = carryCards(carry);
  const owner = ownerOf(s, carrier);
  return sortedById(s.figures).filter(
    (o) => o.id !== carrier.id && !isLarge(o) && ownerOf(s, o) === owner && cards.includes(s.units.get(o.unitId)!.cardId)
      && distance(o.hex, carrier.hex) === 1,
  );
}

/**
 * Where `carried` could be set down when `carrier` moves to `destination` carrying the figures in `lifted`: a hex beside
 * the destination with a tile, no terrain piece, no water or lava, a height within the carried figure's Climb of the
 * destination, no figure except ones being moved, and not in `taken`. Sorted by (q, r).
 */
export function setDownHexes(
  s: GameState, carrier: Figure, destination: Hex, carried: Figure, lifted: ReadonlySet<number>, taken: readonly Hex[],
): Hex[] {
  const climb = cardOf(s, carried).climb;
  const height = heightAt(s, destination);
  return neighbors(destination)
    .filter((h) => {
      const t = tileAt(s.board, h);
      if (t === undefined || t.feature !== 'None' || t.terrain === 'Water' || t.terrain === 'Lava') return false;
      if (Math.abs(t.height - height) > climb || taken.some((x) => hexEq(x, h))) return false;
      const o = figureAt(s, h);
      return o === null || o.id === carrier.id || lifted.has(o.id);
    })
    .sort((a, b) => a.q - b.q || a.r - b.r);
}

/** Why a move's carried list is not allowed, or null when it is (an empty or missing list always is). */
export function carryProblem(s: GameState, carrier: Figure, destination: Hex, carriedList: readonly CarriedFigure[] | null): string | null {
  if (carriedList === null || carriedList.length === 0) return null;
  const carry = cardAbility(cardOf(s, carrier), ABILITY_IDS.Carry);
  if (carry === null) return "That figure can't carry others.";
  if (carriedList.length > carryMaxFigures(carry)) return `It can carry at most ${carryMaxFigures(carry)}.`;
  if (new Set(carriedList.map((c) => c.figureId)).size !== carriedList.length) return 'A figure can only be carried once.';
  if (new Set(carriedList.map((c) => hexKey(c.setDown))).size !== carriedList.length) return "Two carried figures can't share a hex.";
  const eligible = new Set(carryEligible(s, carrier).map((f) => f.id));
  if (carriedList.some((c) => !eligible.has(c.figureId))) return "That figure can't be carried.";
  const lifted = new Set(carriedList.map((c) => c.figureId));
  for (const c of carriedList)
    if (!setDownHexes(s, carrier, destination, s.figures.get(c.figureId)!, lifted, []).some((h) => hexEq(h, c.setDown)))
      return "A carried figure can't be set down there.";
  return null;
}

/**
 * Sets each carried figure down (after the carrier has finished its path), emitting FigureCarried, then opens any coffer
 * and claims any shrine it lands on.
 */
export function setDown(s: GameState, carrierId: number, carriedList: readonly CarriedFigure[] | null, events: GameEvent[]): GameState {
  if (carriedList === null || carriedList.length === 0) return s;
  for (const c of carriedList) {
    const f = s.figures.get(c.figureId)!;
    s = { ...s, figures: new Map(s.figures).set(f.id, { ...f, hex: c.setDown, facing: s.figures.get(carrierId)!.facing }) };
    events.push({ type: 'FigureCarried', carrierId, figureId: f.id, from: f.hex, to: c.setDown });
  }
  for (const c of carriedList) {
    if (s.phase === 'GameOver' || !s.figures.has(c.figureId)) continue;
    s = openIfOnCoffer(s, c.figureId, events);
    s = claimIfOnShrine(s, c.figureId, events);
  }
  return s;
}
