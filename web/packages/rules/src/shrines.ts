// Ported from src/Tactics.Rules/Shrines.cs (`Holder` is `shrineHolder`, `Held` is `shrinesHeld`, `Bonus` is `shrineBonus`).
// Shrines: who holds each one, and what the held shrines give a player's team. A shrine is held by the team of the
// figure standing on it, and only while it stands there.
import { type PlayerId, type Shrine, type TeamId, tileAt } from './board';
import { SHRINE_BONUS } from './constants';
import type { GameEvent } from './events';
import { type GameState, figureAt, footprint, ownerOf, teamOf } from './gameState';
import type { Hex } from './hex';
import { sortedById } from './util';

/** The team holding the shrine on `hex`, or null if it isn't a shrine or no figure stands on it. */
export function shrineHolder(s: GameState, hex: Hex): TeamId | null {
  const t = tileAt(s.board, hex);
  if (t === undefined || t.shrine === 'None') return null;
  const f = figureAt(s, hex);
  return f !== null ? teamOf(s, ownerOf(s, f)) : null;
}

/** How many shrines of `kind` the team of `player` holds. */
export function shrinesHeld(s: GameState, player: PlayerId, kind: Shrine): number {
  const team = teamOf(s, player);
  return sortedById(s.figures)
    .filter((f) => teamOf(s, ownerOf(s, f)) === team)
    .reduce((sum, f) => sum + footprint(f).filter((h) => tileAt(s.board, h)?.shrine === kind).length, 0);
}

/** The shrine's dice or move points for `player`'s team: SHRINE_BONUS per shrine held. */
export const shrineBonus = (s: GameState, player: PlayerId, kind: Shrine): number => shrinesHeld(s, player, kind) * SHRINE_BONUS;

/** After a figure arrives on a hex by a move or a pull: if it is alive on a shrine, its team now holds it. */
export function claimIfOnShrine(s: GameState, figureId: number, events: GameEvent[]): GameState {
  const f = s.figures.get(figureId);
  if (s.phase === 'GameOver' || f === undefined) return s;
  for (const h of footprint(f)) {
    const t = tileAt(s.board, h);
    if (t !== undefined && t.shrine !== 'None') events.push({ type: 'ShrineClaimed', figureId, at: h, shrine: t.shrine });
  }
  return s;
}
