// Test helper (no C# counterpart): reads the replay files that tools/Replays writes (test/replays), shared by the rules
// replay test and the @shackle/ai replay parity test.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createGame, loadBoard, startDraft } from '../../src/index';
import type { Army, Board, DraftCommand, DraftSession, GameState, MatchRules, UnitCard } from '../../src/index';
import { readData } from './testData';

export type Json = any; // the replay files are untyped JSON

export const REPLAY_DIR = join(import.meta.dirname, '..', 'replays');

/** The replay file names (with `.json`), in name order. */
export const replayFiles = (): string[] => readdirSync(REPLAY_DIR).filter((f) => f.endsWith('.json')).sort();

export const readReplay = (file: string): Json => JSON.parse(readFileSync(join(REPLAY_DIR, file), 'utf8'));

/** JSON text with object keys sorted, so two values are the same when they hold the same data, whatever the key order. */
export const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x !== null && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x);
export const same = (a: unknown, b: unknown): boolean => canon(a) === canon(b);

/**
 * The recorder tags every nested record with its C# type name, so each SpecialAttackResolved.hits entry carries
 * "type": "SpecialHit". The TS SpecialHit is a plain record without it, and toReplayJson stays a pure shape converter,
 * so the tag is dropped here, from the recorded side and only inside SpecialAttackResolved.hits.
 */
export const untagHits = (events: Json[]): Json[] =>
  events.map((e) => (e.type === 'SpecialAttackResolved' ? { ...e, hits: e.hits.map(({ type: _t, ...h }: Json) => h) } : e));

/** Describes the first differing element of two event (or log, or figure) lists. */
export function mismatch(name: string, step: number, cmdType: string, got: Json[], want: Json[]): string {
  let i = 0;
  while (i < Math.max(got.length, want.length) && same(got[i], want[i])) i++;
  return `${name}: step ${step} (${cmdType}): first differing event is #${i}\n  expected ${JSON.stringify(want[i])}\n  actual   ${JSON.stringify(got[i])}`;
}

/** A match replay's board, armies and starting state, from its header. */
export function matchSetup(d: Json, cards: ReadonlyMap<string, UnitCard>): { board: Board; armies: Map<string, Army>; start: GameState } {
  const board = loadBoard(readData('maps', `${d.map}.json`));
  const armies = new Map(Object.entries(d.armies as Record<string, string[]>).map(([id, cardIds]) => [id, { id, name: id, cardIds }]));
  const start = createGame(board, cards, armies, d.slots, BigInt(d.seed), d.rules);
  return { board, armies, start };
}

/** A draft replay's rules and opening session, from its header. */
export function draftSetup(d: Json, cards: ReadonlyMap<string, UnitCard>): { rules: MatchRules; start: DraftSession } {
  const pool = new Map((d.pool as string[]).map((id) => [id, cards.get(id)!] as const));
  const rules: MatchRules = { rounds: d.rules.rounds, armyPoints: d.rules.armyPoints, draftStyle: d.rules.draftStyle };
  return { rules, start: startDraft(pool, rules, d.seats, BigInt(d.seed)) };
}

/** A recorded draft step's command. */
export const decodeDraftCommand = (c: Json): DraftCommand =>
  c.type === 'DraftPick' ? { type: 'DraftPick', seat: c.seat, cardId: c.cardId } : { type: 'DraftPass', seat: c.seat };
