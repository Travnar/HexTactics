// Ported from src/Tactics.Rules/PlayerView.cs (`PlayerView.For` is `viewFor`, `PlayerView.FaceDown` is `faceDown`).
import { type PlayerId } from './board';
import { type GameState, teamOf } from './gameState';
import { rng } from './rng';

/** What an opponent's unrevealed order looks like in a player's view. */
export const HIDDEN = '';

/**
 * What one player is allowed to see: opponents' unrevealed orders and Feints and every unopened coffer's face are
 * blanked, and dice can't be predicted. Teammates see each other's orders and Feints, so allies can plan together.
 */
export function viewFor(s: GameState, viewer: PlayerId): GameState {
  const orders = new Map<PlayerId, readonly string[]>();
  for (const [p, list] of s.orders) {
    if (teamOf(s, p) === teamOf(s, viewer)) orders.set(p, list);
    else {
      const revealed = s.revealedCount.get(p) ?? 0;
      orders.set(p, list.map((id, k) => (k < revealed ? id : HIDDEN)));
    }
  }
  const feints = new Map<PlayerId, string>();
  for (const [p, id] of s.feints) if (teamOf(s, p) === teamOf(s, viewer)) feints.set(p, id);
  const coffers = new Map([...s.coffers].map(([k]) => [k, 'Unknown' as const]));
  return { ...s, orders, feints, coffers, rng: rng(0n) };
}

/**
 * The units under `owner`'s markers still face down this round, the Feint among them, sorted by unit id (ordinal) so
 * nothing tells which is which. Empty until every order is in and turns begin.
 */
export function faceDown(s: GameState, owner: PlayerId): string[] {
  const orders = s.orders.get(owner);
  if (s.phase !== 'Turns' || orders === undefined) return [];
  const down = orders.slice(s.revealedCount.get(owner) ?? 0);
  const feint = s.feints.get(owner);
  if (feint !== undefined) down.push(feint);
  return down.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
