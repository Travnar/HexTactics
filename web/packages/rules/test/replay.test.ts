// Replay parity: every recorded C# match and draft (test/replays, written by tools/Replays) must replay identically.
import { describe, expect, it } from 'vitest';
import { apply, loadCards, sortedById, toReplayJson, draftApply, picksOf } from '../src/index';
import { readData } from './helpers/testData';
import { type Json, decodeDraftCommand, draftSetup, matchSetup, mismatch, readReplay, replayFiles, same, untagHits } from './helpers/replayFormat';

const files = replayFiles();

describe('replays', () => {
  const cards = loadCards(readData('cards.json'));

  for (const file of files) {
    const name = file.replace(/\.json$/, '');
    const d: Json = readReplay(file);

    if (d.kind === 'match') {
      it(name, () => {
        let s = matchSetup(d, cards).start;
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
        let s = draftSetup(d, cards).start;
        if (!same(s.order, d.final.order)) throw new Error(`${name}: seat order expected ${JSON.stringify(d.final.order)}, actual ${JSON.stringify(s.order)}`);
        d.steps.forEach((step: Json, i: number) => {
          const c = step.command;
          const r = draftApply(s, decodeDraftCommand(c));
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
    const kinds = files.map((f) => readReplay(f).kind);
    expect(kinds.filter((k) => k === 'match').length).toBe(48);
    expect(kinds.filter((k) => k === 'draft').length).toBe(6);
  });
});
