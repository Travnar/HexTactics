// AI replay parity (no C# counterpart): the recorded C# matches and drafts (rules/test/replays, written by
// tools/Replays) were played by the C# AI. With the recorder's seeds, the TS AI must choose exactly what it chose:
// the same drafted armies, the same command at every match step, and the same pick at every draft step.
import { describe, expect, it } from 'vitest';
import { type GameState, type PlayerId, activePlayer, apply, draftApply, draftTurn, isEliminated, loadCards, toReplayJson, viewFor } from '@shackle/rules';
import { readData } from '../../rules/test/helpers/testData';
import { type Json, canon, decodeDraftCommand, draftSetup, matchSetup, readReplay, replayFiles, same } from '../../rules/test/helpers/replayFormat';
import { GreedyAgent, chooseArmy, chooseDraftPick } from '../src/index';

const files = replayFiles();

/** The recorder's acting player: during AssignOrders the first living player without orders, else the active player. */
function actingPlayer(s: GameState): PlayerId {
  if (s.phase !== 'AssignOrders') return activePlayer(s);
  const p = s.players.find((x) => !isEliminated(s, x.id) && !s.orders.has(x.id));
  if (p === undefined) throw new Error('no player left to give orders');
  return p.id;
}

describe('[web] AI replay parity', () => {
  const cards = loadCards(readData('cards.json'));

  for (const file of files) {
    const name = file.replace(/\.json$/, '');
    const d: Json = readReplay(file);

    if (d.kind === 'match') {
      it(`${name}: same armies and commands`, { timeout: 60_000 }, () => {
        const seed = BigInt(d.seed);
        const { board, start } = matchSetup(d, cards);
        for (const slot of d.slots) {
          if (!(slot.armyId as string).startsWith('draft-')) continue;
          const got = chooseArmy(cards, d.rules.armyPoints, board.startZones[slot.startZone]!.length, seed * 16n + BigInt(slot.id), d.rules.draftStyle);
          const want = d.armies[slot.armyId];
          if (!same(got, want)) throw new Error(`${name}: army ${slot.armyId} differs\n  recorded ${JSON.stringify(want)}\n  TS       ${JSON.stringify(got)}`);
        }
        const agents = new Map<PlayerId, GreedyAgent>(d.slots.map((slot: Json) => [slot.id, new GreedyAgent(seed * 10n + BigInt(slot.id))]));
        let s = start;
        d.steps.forEach((step: Json, i: number) => {
          const p = actingPlayer(s);
          const got = toReplayJson(agents.get(p)!.decide(viewFor(s, p), p));
          if (canon(got) !== canon(step.command)) {
            throw new Error(`${name}: step ${i} (player ${p}, round ${s.round}, ${s.phase}): the TS AI chose differently\n  recorded ${canon(step.command)}\n  TS       ${canon(got)}`);
          }
          const r = apply(s, step.command);
          if (!r.ok) throw new Error(`${name}: step ${i} (${step.command.type}) was refused: ${r.error}`);
          s = r.state;
        });
        expect(s.phase).toBe('GameOver');
      });
    } else if (d.kind === 'draft') {
      it(`${name}: same picks`, { timeout: 60_000 }, () => {
        const seed = BigInt(d.seed);
        let s = draftSetup(d, cards).start;
        d.steps.forEach((step: Json, n: number) => {
          const c = step.command;
          const seat = draftTurn(s);
          if (seat === null || seat !== c.seat) throw new Error(`${name}: step ${n}: recorded seat ${c.seat}, but it is seat ${seat}'s turn`);
          const got = chooseDraftPick(s, seat, seed * 100n + BigInt(n));
          const want = c.type === 'DraftPick' ? c.cardId : null;
          if (got !== want) throw new Error(`${name}: step ${n} (seat ${seat}): recorded ${JSON.stringify(want)}, TS ${JSON.stringify(got)}`);
          const r = draftApply(s, decodeDraftCommand(c));
          if (r.error !== null) throw new Error(`${name}: step ${n} (${c.type}) was refused: ${r.error}`);
          s = r.session;
        });
        expect(draftTurn(s)).toBeNull();
      });
    } else {
      it(`${name}: known replay kind`, () => { throw new Error(`${name}: unknown replay kind ${d.kind}`); });
    }
  }

  it('covers every replay file: 48 matches and 6 drafts', () => {
    const kinds = files.map((f) => readReplay(f).kind);
    expect(kinds.filter((k) => k === 'match').length).toBe(48);
    expect(kinds.filter((k) => k === 'draft').length).toBe(6);
  });
});
