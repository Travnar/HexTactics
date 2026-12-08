// Test helper (C# counterpart: tests/Tactics.Rules.Tests/Driver.cs). Drives a game through commands in tests.
// Not ported: Driver.Json (serialises events for text comparison; nothing ported uses it yet).
import { expect } from 'vitest';
import type { PlayerId } from '../../src/board';
import { assignOrders, endActivation, type Command } from '../../src/commands';
import type { GameEvent } from '../../src/events';
import { apply } from '../../src/gameRules';
import { activePlayer, type GameState } from '../../src/gameState';
import { P } from './testGames';

export const U = (seat: number, card: string): string => `${seat}:${card}`;

/** Applies a command that must succeed; returns the new state and the events. */
export function doCmd(s: GameState, c: Command): [GameState, GameEvent[]] {
  const r = apply(s, c);
  expect(r.ok, `${JSON.stringify(c)} rejected: ${r.error}`).toBe(true);
  return [r.state, [...r.events]];
}

/** Asserts a command is rejected: same state object, an error, no events. */
export function reject(s: GameState, c: Command): void {
  const r = apply(s, c);
  expect(r.ok, `${JSON.stringify(c)} should have been rejected`).toBe(false);
  expect(r.error).not.toBeNull();
  expect(r.state).toBe(s);
  expect(r.events).toHaveLength(0);
}

/** Submits orders: each player's three markers on the given card (per seat). A null entry skips that seat. */
export function allOrders(s: GameState, ...cardsPerSeat: (readonly string[] | null)[]): [GameState, GameEvent[]] {
  const events: GameEvent[] = [];
  cardsPerSeat.forEach((cardIds, i) => {
    if (cardIds === null) return;
    let ev: GameEvent[];
    [s, ev] = doCmd(s, assignOrders(P(i), cardIds.map((c) => U(i, c))));
    events.push(...ev);
  });
  return [s, events];
}

export const three = (card: string): string[] => [card, card, card];

/** Ends activations until the given player is active (within the current round). */
export function endUntilActive(s: GameState, p: PlayerId): [GameState, GameEvent[]] {
  const events: GameEvent[] = [];
  while (s.phase === 'Turns' && activePlayer(s) !== p) {
    let ev: GameEvent[];
    [s, ev] = doCmd(s, endActivation(activePlayer(s)));
    events.push(...ev);
  }
  return [s, events];
}
