// Ported from src/Tactics.Rules/MatchRules.cs (MatchRules) and the DraftStyle enum of Draft.cs.
import { ARMY_POINT_BUDGET, MAX_ROUNDS } from './constants';

/** How a match's armies are drafted. */
export type DraftStyle =
  /** A hero once per army; a squad as many times as points and the start zone allow. */
  | 'Copies'
  /** Nothing repeats within an army; players draft on their own, at the same time. */
  | 'OnePerArmy'
  /** Each card goes to only one army in the whole match; players take turns picking (see draftSession.ts). */
  | 'OnePerMatch';

export const DRAFT_STYLES: readonly DraftStyle[] = ['Copies', 'OnePerArmy', 'OnePerMatch'];

/** The rules a match is played under, chosen before it starts. */
export type MatchRules = { readonly rounds: number; readonly armyPoints: number; readonly draftStyle: DraftStyle };

export const MIN_ROUNDS = 6, MAX_MATCH_ROUNDS = 20, MIN_POINTS = 150, MAX_POINTS = 600, POINT_STEP = 50;

/** The game as it always played. */
export const DEFAULT_MATCH_RULES: MatchRules = { rounds: MAX_ROUNDS, armyPoints: ARMY_POINT_BUDGET, draftStyle: 'Copies' };

/** Null when every value is allowed; otherwise why not. */
export function validateMatchRules(r: MatchRules): string | null {
  if (r.rounds < MIN_ROUNDS || r.rounds > MAX_MATCH_ROUNDS) return `A match lasts ${MIN_ROUNDS} to ${MAX_MATCH_ROUNDS} rounds.`;
  if (r.armyPoints < MIN_POINTS || r.armyPoints > MAX_POINTS || r.armyPoints % POINT_STEP !== 0)
    return `Armies get ${MIN_POINTS} to ${MAX_POINTS} points, in steps of ${POINT_STEP}.`;
  if (!DRAFT_STYLES.includes(r.draftStyle)) return 'Unknown draft style.';
  return null;
}
