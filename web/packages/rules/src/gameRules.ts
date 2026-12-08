// Ported from src/Tactics.Rules/GameRules.cs. STUB: Task 7 ports the real rules; until then every command is rejected.
import type { Command } from './commands';
import type { ApplyResult } from './events';
import type { GameState } from './gameState';

export function apply(s: GameState, _c: Command): ApplyResult {
  return { state: s, events: [], ok: false, error: 'not ported yet' };
}
