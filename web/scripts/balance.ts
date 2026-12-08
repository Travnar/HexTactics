// Balance simulator: plays seeded 1v1 AI-vs-AI games on Chainridge and reports per-card and preset win rates.
// A port of tools/Balance/Program.cs; the report matches the C# tool's line for line for the same --games and --seed (C# writes CRLF on Windows, this script LF).
// Usage: npm run balance -- --games N --seed S
// Output is plain text and deterministic for a given seed and data set.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARMY_POINT_BUDGET, type Army, type Board, type PlayerSlot, type UnitCard,
  createGame, draftCost, loadArmies, loadBoard, loadCards,
} from '@shackle/rules';
import { GreedyAgent, chooseArmy, runMatch } from '@shackle/ai';

let games = 400;
let seed = 1n;
const args = process.argv.slice(2);
for (let a = 0; a < args.length; a++) {
  const next = args[a + 1];
  if (args[a] === '--games' && next !== undefined && /^[+-]?\d+$/.test(next)) { games = Number(next); a++; }
  else if (args[a] === '--seed' && next !== undefined && /^\+?\d+$/.test(next)) { seed = BigInt(next); a++; }
  else { console.error('Usage: Balance --games N --seed S'); process.exit(1); }
}
if (games < 1) { console.error('--games must be at least 1.'); process.exit(1); }

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const data = (...parts: string[]): string => readFileSync(join(dataDir, ...parts), 'utf8');
const cards = loadCards(data('cards.json'));
const presets = loadArmies(data('armies.json'));
const board = loadBoard(data('maps', 'ridge.json'));
const budget = ARMY_POINT_BUDGET;
const HEAD_TO_HEAD_PER_SIDE = 100;

// Seed layout: drafted game i uses seed*1_000_000 + i + 1; preset game k uses seed*1_000_000 + 500_000 + k + 1.
const baseSeed = seed * 1_000_000n;

/** Plays one game and returns the winning seat, or null for a draw. */
function play(
  b: Board, c: ReadonlyMap<string, UnitCard>, armies: ReadonlyMap<string, Army>, slots: readonly PlayerSlot[], gameSeed: bigint,
): number | null {
  const start = createGame(b, c, armies, slots, gameSeed);
  const agents = new Map(slots.map((s) => [s.id, new GreedyAgent(gameSeed * 10n + BigInt(s.id))] as const));
  const { final } = runMatch(start, agents);
  if (final.winningTeam === null) return null;
  return slots.find((s) => s.team === final.winningTeam)!.id;
}

// --- (a) drafted games ---
type DraftedGame = { ids: (readonly string[])[]; winnerSeat: number | null };
const drafted: DraftedGame[] = [];
for (let i = 0; i < games; i++) {
  const gameSeed = baseSeed + BigInt(i) + 1n;
  const armies = new Map<string, Army>();
  const ids: (readonly string[])[] = [];
  const slots: PlayerSlot[] = [];
  for (let seat = 0; seat < 2; seat++) {
    // Seats alternate zones: in even games seat 0 starts in zone 0, in odd games in zone 1.
    const zone = (seat + i) % 2;
    ids[seat] = chooseArmy(cards, budget, board.startZones[zone]!.length, gameSeed * 2n + BigInt(seat));
    if (ids[seat]!.length === 0) throw new Error(`Drafter found no valid army for game ${i} seat ${seat}.`);
    armies.set(`draft-${seat}`, { id: `draft-${seat}`, name: `Draft ${seat}`, cardIds: ids[seat]! });
    slots[seat] = { id: seat, team: seat, armyId: `draft-${seat}`, startZone: zone };
  }
  drafted.push({ ids, winnerSeat: play(board, cards, armies, slots, gameSeed) });
}

// --- (b) preset head-to-head ---
// Winner as "ironbound seat" result: 1 ironbound, 0 unfettered, null draw.
const presetGames: (1 | 0 | null)[] = [];
for (let k = 0; k < 2 * HEAD_TO_HEAD_PER_SIDE; k++) {
  const gameSeed = baseSeed + 500_000n + BigInt(k) + 1n;
  const ironFirst = k < HEAD_TO_HEAD_PER_SIDE;
  const a0 = ironFirst ? 'ironbound' : 'unfettered';
  const a1 = ironFirst ? 'unfettered' : 'ironbound';
  const slots: PlayerSlot[] = [
    { id: 0, team: 0, armyId: a0, startZone: 0 },
    { id: 1, team: 1, armyId: a1, startZone: 1 },
  ];
  const winnerSeat = play(board, cards, presets, slots, gameSeed);
  presetGames.push(winnerSeat === null ? null : (winnerSeat === 0) === ironFirst ? 1 : 0);
}

// --- report ---
const pct = (score: number, n: number): string => (n === 0 ? '   -  ' : `${((100.0 * score) / n).toFixed(1).padStart(5)}%`);
const lines: string[] = [];
const out = (s = ''): void => { lines.push(s); };

out(`HexTactics balance: ${games} drafted games, seed ${seed}, budget ${budget}, board ${board.name}`);
out('Win rate counts a win as 1, a draw as 1/2, a loss as 0, per army (each game has two armies).');
out();
out('Card                   Cost  Armies  WinIncl  WinExcl');
const ordinal = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
for (const card of [...cards.values()].sort((x, y) => ordinal(x.id, y.id))) {
  let inN = 0, outN = 0, inScore = 0, outScore = 0;
  for (const g of drafted) {
    for (let seat = 0; seat < 2; seat++) {
      const score = g.winnerSeat === null ? 0.5 : g.winnerSeat === seat ? 1 : 0;
      if (g.ids[seat]!.includes(card.id)) { inN++; inScore += score; }
      else { outN++; outScore += score; }
    }
  }
  out(`${card.id.padEnd(22)} ${String(card.points).padStart(4)}  ${String(inN).padStart(6)}  ${pct(inScore, inN).padStart(7)}  ${pct(outScore, outN).padStart(7)}`);
}
const draftedDraws = drafted.filter((g) => g.winnerSeat === null).length;
const seat0Wins = drafted.filter((g) => g.winnerSeat === 0).length;
out();
out(`Drafted games: seat 0 wins ${seat0Wins}, seat 1 wins ${games - seat0Wins - draftedDraws}, draws ${draftedDraws}`);

const ironWins = presetGames.filter((r) => r === 1).length;
const unfWins = presetGames.filter((r) => r === 0).length;
const presetDraws = presetGames.filter((r) => r === null).length;
const cost = (id: string): string => String(draftCost(cards, presets.get(id)!.cardIds)).padStart(4);
out();
out(`Presets head-to-head (${HEAD_TO_HEAD_PER_SIDE} games each seat order):`);
out(`  ironbound  ${cost('ironbound')} pts  wins ${String(ironWins).padStart(3)}  win rate ${pct(ironWins + presetDraws / 2.0, presetGames.length)}`);
out(`  unfettered ${cost('unfettered')} pts  wins ${String(unfWins).padStart(3)}  win rate ${pct(unfWins + presetDraws / 2.0, presetGames.length)}`);
out(`  draws ${presetDraws}`);
out();
const allGames = games + presetGames.length;
out(`Draw rate: ${pct(draftedDraws + presetDraws, allGames)} (${draftedDraws + presetDraws} of ${allGames} games)`);
process.stdout.write(lines.join('\n') + '\n');
