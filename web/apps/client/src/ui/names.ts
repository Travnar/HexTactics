// How the HUD and the cards name players and units, from Godot Hud.cs (UnitCardName, Numeral) and MatchNaming.cs.
import { type GameState, type PlayerId, type Unit, copyOf } from '@shackle/rules';
import { type Rgba, playerColor } from '../table/visualCatalog';

/** I, II, III, then plain numbers (Hud.Numeral). */
export function numeral(index: number): string {
  return index === 0 ? 'I' : index === 1 ? 'II' : index === 2 ? 'III' : String(index + 1);
}

/** Players' own names (online: from the match's seats), or undefined where a seat has none. */
export type SeatNames = (p: PlayerId) => string | undefined;

/**
 * "You" for the viewer; otherwise the seat's own name if `names` has one (online); else "Computer" against one
 * opponent, "Computer 2" among several, and "Player 3" when watching.
 */
export function playerName(view: GameState, me: PlayerId | null, p: PlayerId, names?: SeatNames): string {
  if (me !== null && p === me) return 'You';
  const own = names?.(p);
  if (own !== undefined) return own;
  if (me === null) return `Player ${p + 1}`;
  if (p === me) return 'You';
  return view.players.length === 2 ? 'Computer' : `Computer ${p}`;
}

/** "Your turn" or "Computer 2's turn". */
export function whoseTurn(view: GameState, me: PlayerId | null, p: PlayerId, names?: SeatNames): string {
  return me !== null && p === me ? 'Your turn' : `${playerName(view, me, p, names)}'s turn`;
}

/** The card name of a unit, with " I", " II"… when its owner fields more than one unit of that card (Hud.UnitCardName). */
export function unitCardName(view: GameState, unit: Unit): string {
  const name = view.cards.get(unit.cardId)?.name ?? unit.cardId;
  let copies = 0;
  for (const u of view.units.values()) if (u.owner === unit.owner && u.cardId === unit.cardId) copies++;
  return copies > 1 ? `${name} ${numeral(copyOf(unit.id) - 1)}` : name;
}

/** A unit's name by id, or the id itself for a unit the view doesn't hold. */
export function unitName(view: GameState, unitId: string): string {
  const u = view.units.get(unitId);
  return u === undefined ? unitId : unitCardName(view, u);
}

/** A catalog colour as CSS. */
export function css(c: Rgba, alpha = c.a): string {
  return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${alpha})`;
}

/** A seat's colour as CSS. */
export function seatCss(p: PlayerId): string {
  return css(playerColor(p));
}
