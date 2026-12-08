// Replay parity: every recorded C# match and draft (test/replays, written by tools/Replays) must replay identically.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apply, createGame, loadBoard, loadCards, sortedById, toReplayJson, startDraft, draftApply, picksOf } from '../src/index';
import type { MatchRules } from '../src/index';
import { readData } from './helpers/testData';

const DIR = join(import.meta.dirname, 'replays');
const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();

type Json = any; // the replay files are untyped JSON

/** JSON text with object keys sorted, so two values are the same when they hold the same data, whatever the key order. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x !== null && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x);
const same = (a: unknown, b: unknown): boolean => canon(a) === canon(b);

/**
 * The recorder tags every nested record with its C# type name, so each SpecialAttackResolved.hits entry carries
 * "type": "SpecialHit". The TS SpecialHit is a plain record without it, and toReplayJson stays a pure shape converter,
 * so the tag is dropped here, from the recorded side and only inside SpecialAttackResolved.hits.
 */
const untagHits = (events: Json[]): Json[] =>
  events.map((e) => (e.type === 'SpecialAttackResolved' ? { ...e, hits: e.hits.map(({ type: _t, ...h }: Json) => h) } : e));

function mismatch(name: string, step: number, cmdType: string, got: Json[], want: Json[]): string {
  let i = 0;
  while (i < Math.max(got.length, want.length) && same(got[i], want[i])) i++;
  return `${name}: step ${step} (${cmdType}): first differing event is #${i}\n  expected ${JSON.stringify(want[i])}\n  actual   ${JSON.stringify(got[i])}`;
}

describe('replays', () => {
  const cards = loadCards(readData('cards.json'));

  for (const file of files) {
    const name = file.replace(/\.json$/, '');
    const d: Json = JSON.parse(readFileSync(join(DIR, file), 'utf8'));

    if (d.kind === 'match') {
      it(name, () => {
        const board = loadBoard(readData('maps', `${d.map}.json`));
        const armies = new Map(Object.entries(d.armies as Record<string, string[]>).map(([id, cardIds]) => [id, { id, name: id, cardIds }]));
        let s = createGame(board, cards, armies, d.slots, BigInt(d.seed), d.rules);
        d.steps.forEach((step: Json, i: number) => {
          const r = apply(s, step.command);
          if (!r.ok) throw new Error(`${name}: step ${i} (${step.command.type}) was refused: ${r.error}`);
          const got = toReplayJson(r.events) as Json[], want = untagHits(step.events);
          if (!same(got, want)) throw new Error(mismatch(name, i, step.command.type, got, want));
          s = r.state;
        });
        const mine = { round: s.round, phase: s.phase, winningTeam: s.winningTeam, isDraw: s.isDraw, rng: s.rng.state.toString() };
        const { figures, ...want } = d.final;
        for (const k of Object.keys(mine) as (keyof typeof mine)[]) {
          if (!same(mine[k], want[k])) throw new Error(`${name}: final ${k} differs: expected ${JSON.stringify(want[k])}, actual ${JSON.stringify(mine[k])}`);
        }
        const gotFigures = toReplayJson(sortedById(s.figures)) as Json[];
        if (!same(gotFigures, figures)) throw new Error(mismatch(`${name} final figures`, d.steps.length, 'final', gotFigures, figures));
        expect(d.steps.length).toBeGreaterThan(0);
      });
    } else if (d.kind === 'draft') {
      it(name, () => {
        const pool = new Map((d.pool as string[]).map((id) => [id, cards.get(id)!] as const));
        const rules: MatchRules = { rounds: d.rules.rounds, armyPoints: d.rules.armyPoints, draftStyle: d.rules.draftStyle };
        let s = startDraft(pool, rules, d.seats, BigInt(d.seed));
        if (!same(s.order, d.final.order)) throw new Error(`${name}: seat order expected ${JSON.stringify(d.final.order)}, actual ${JSON.stringify(s.order)}`);
        d.steps.forEach((step: Json, i: number) => {
          const c = step.command;
          const r = draftApply(s, c.type === 'DraftPick' ? { type: 'DraftPick', seat: c.seat, cardId: c.cardId } : { type: 'DraftPass', seat: c.seat });
          if (r.error !== null) throw new Error(`${name}: step ${i} (${c.type}) was refused: ${r.error}`);
          s = r.session;
        });
        if (!same(s.log, d.final.log)) {
          throw new Error(mismatch(`${name} final log`, d.steps.length, 'final', s.log as Json[], d.final.log));
        }
        for (const [seat, ids] of Object.entries(d.final.picks)) {
          if (!same(picksOf(s, Number(seat)), ids)) throw new Error(`${name}: seat ${seat} picks expected ${JSON.stringify(ids)}, actual ${JSON.stringify(picksOf(s, Number(seat)))}`);
        }
        expect(Object.keys(d.final.picks).length).toBe(d.seats.length);
      });
    } else {
      it(name, () => { throw new Error(`${name}: unknown replay kind ${d.kind}`); });
    }
  }

  it('[web] every replay file is covered: 48 matches and 6 drafts', () => {
    const kinds = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')).kind);
    expect(kinds.filter((k) => k === 'match').length).toBe(48);
    expect(kinds.filter((k) => k === 'draft').length).toBe(6);
  });
});
