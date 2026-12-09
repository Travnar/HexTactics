// A whole online match end to end, the way three browsers and a computer seat would play it: the lobby set up by the
// host, the turn draft (the computer picks too), Ready and Start, one player dropping out mid-match and coming back
// with the same token two turns later, Game over, and a rematch with the same seats. Then the secrets scan: every frame
// each browser was sent is read back, and none carries another team's hidden orders or Feint, an unopened coffer's
// face, a seed, the RNG or a browser's token.
//
// Deterministic: the server's seeds come from a seeded `crypto.getRandomValues`, and its timers run on the test clock,
// so a computer moves only when the test advances it, and every drop and rejoin happens while the game stands still.
import { type OnlineServerMessage, decode } from '@shackle/protocol';
import { type DraftSession, type GameState, HIDDEN, type MatchRules, draftDone, draftOptions, draftTurn, rng, teamOf } from '@shackle/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Of, type TestClient, type TestServer, act, autoPlay, last, of, room, startTestServer,
} from './helpers';

let server: TestServer | null = null;
afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = null;
});

const RULES: MatchRules = { rounds: 6, armyPoints: 200, draftStyle: 'OnePerMatch' };
const COMPUTER_SEAT = 3;

/** A seeded stand-in for `crypto.getRandomValues` (splitmix64 over the bytes), so every seed the server draws repeats. */
function seededRandomValues(seed: bigint): <T extends ArrayBufferView | null>(array: T) => T {
  let x = seed;
  const next = (): bigint => {
    x = (x + 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
    let z = x;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & 0xffffffffffffffffn;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & 0xffffffffffffffffn;
    return z ^ (z >> 31n);
  };
  return (array) => {
    if (array === null) return array;
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = 0; i < bytes.length; i += 8) {
      let v = next();
      for (let j = i; j < Math.min(i + 8, bytes.length); j++, v >>= 8n) bytes[j] = Number(v & 0xffn);
    }
    return array;
  };
}

/** Each client's message count, to tell when nothing is in flight. */
const total = (cs: readonly TestClient[]): number => cs.reduce((n, c) => n + c.all().length, 0);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Waits until no client has received anything for a little while: every reply to what was sent is in. */
async function quiet(cs: readonly TestClient[]): Promise<void> {
  let seen = -1;
  while (seen !== total(cs)) {
    seen = total(cs);
    await sleep(15);
  }
}

/**
 * Runs the server's clock a millisecond at a time (the computer's moves and the draft's picks are due at once with no
 * pause configured), letting everything settle between steps, until `done` holds.
 */
async function runUntil(s: TestServer, cs: () => readonly TestClient[], done: () => boolean, what: string, limit = 3000): Promise<void> {
  for (let i = 0; i < limit; i++) {
    await quiet(cs());
    if (done()) return;
    s.clock.advance(1);
  }
  throw new Error(`never got to: ${what}`);
}

/** Each human picks its first option on its own turn in the draft (and passes once nothing fits). */
function autoPick(c: TestClient): () => void {
  return c.onMessage((m) => {
    if (m.kind !== 'draft' || m.session === null || draftDone(m.session) || draftTurn(m.session) !== m.seat) return;
    c.send({ kind: 'draftPick', gameId: 0, cardId: draftOptions(m.session, m.seat)[0] ?? null });
  });
}

/** No secret of another team is in this view: unrevealed orders and Feints of other teams are blank, coffers unknown. */
function expectOwnView(v: GameState, seat: number): void {
  for (const [p, list] of v.orders) {
    if (teamOf(v, p) === teamOf(v, seat)) continue;
    const revealed = v.revealedCount.get(p) ?? 0;
    list.forEach((id, k) => { if (k >= revealed) expect(id).toBe(HIDDEN); });
  }
  for (const p of v.feints.keys()) expect(teamOf(v, p)).toBe(teamOf(v, seat));
  for (const face of v.coffers.values()) expect(face).toBe('Unknown');
  expect(v.rng).toEqual(rng(0n));
}

const gameOver = (c: TestClient, gameId: number): boolean =>
  of(c, 'match').some((m) => m.gameId === gameId && m.view.phase === 'GameOver');

describe('a whole online match', () => {
  it('no message to a player ever carries another team\'s hidden orders, Feint, coffer faces, a seed or the RNG', async () => {
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(seededRandomValues(20261209n) as typeof crypto.getRandomValues);
    const s = (server = await startTestServer({ manualTimers: true, minThinkMs: 0, draftPickMs: 0 }));
    const errors: string[] = [];

    // ---------- the lobby ----------
    const a = await s.connect('Ana');
    a.send({ kind: 'createRoom', mapId: 'ridge' });
    const code = (await a.next('room')).room.code;
    // Seats 0-2 for the three browsers, seat 3 a computer, the rest closed.
    await act(a, { kind: 'setKind', seat: 2, seatKind: 'Open' });
    await act(a, { kind: 'setKind', seat: COMPUTER_SEAT, seatKind: 'Computer' });
    for (let i = COMPUTER_SEAT + 1; i < 8; i++) await act(a, { kind: 'setKind', seat: i, seatKind: 'Closed' });
    const b = await s.connect('Ben');
    b.send({ kind: 'joinRoom', code });
    await b.next('room');
    const c = await s.connect('Cy');
    c.send({ kind: 'joinRoom', code });
    await c.next('room');
    // Every seat its own team.
    for (let i = 0; i <= COMPUTER_SEAT; i++) await act(a, { kind: 'setTeam', seat: i, team: 7 - i });
    await act(a, { kind: 'setRules', rules: RULES });
    const seats = room(a).lobby.lobby.seats;
    expect(seats.slice(0, 4).map((x) => [x.name, x.kind, x.team])).toEqual([
      ['Ana', 'Human', 7], ['Ben', 'Human', 6], ['Cy', 'Human', 5], [expect.any(String), 'Computer', 4],
    ]);

    // ---------- the turn draft: the three browsers pick on their turns, the computer on the clock ----------
    const humans = [a, b, c];
    const pickers = humans.map(autoPick);
    await act(a, { kind: 'startTurnDraft' });
    const lobbyNow = () => s.registry.find(code)!.lobby;
    expect(of(a, 'lobbyRefused')).toEqual([]);
    const draftSeed = (lobbyNow().turnDraft as DraftSession).seed;
    expect(draftSeed).not.toBe(0n);
    await runUntil(s, () => humans, () => draftDone(lobbyNow().turnDraft!), 'the end of the draft');
    for (const stop of pickers) stop();
    for (let i = 0; i <= COMPUTER_SEAT; i++) expect(lobbyNow().seats[i]!.army.length).toBeGreaterThan(0);
    expect(lobbyNow().turnDraft!.log.some((p) => p.seat === COMPUTER_SEAT && p.cardId !== null)).toBe(true);

    // ---------- Ready and Start ----------
    for (const h of humans) await act(h, { kind: 'setReady', ready: true });
    let bStop = autoPlay(b, { onError: (e) => errors.push(e) });
    const stops = [a, c].map((h) => autoPlay(h, { onError: (e) => errors.push(e) }));
    a.send({ kind: 'lobby', action: { kind: 'startMatch' } });
    const starts = await Promise.all(humans.map((h) => h.next('matchStart')));
    expect(starts.map((m) => m.yourSeat)).toEqual([0, 1, 2]);
    expect(starts[0]!.seats.map((x) => [x.seat, x.team, x.computer])).toEqual([[0, 7, false], [1, 6, false], [2, 5, false], [3, 4, true]]);
    const gameId = starts[0]!.gameId;
    const host = () => s.registry.find(code)!.match!;
    const matchSeed = host().seed;
    const state = (): GameState => host().state;

    // ---------- Ben drops out once the turns have begun ----------
    await runUntil(s, () => humans, () => state().phase === 'Turns', 'the first turn');
    bStop();
    b.ws.terminate();
    await b.closed;
    await quiet([a, c]);
    expect(room(a).away).toEqual([1]);
    const turnsSeen = (): number =>
      of(a, 'match').filter((m) => m.gameId === gameId).flatMap((m) => m.events).filter((e) => e.type === 'TurnStarted').length;
    const turnsAtDrop = turnsSeen();

    // ---------- ... and comes back with the same token two turns later ----------
    await runUntil(s, () => [a, c], () => turnsSeen() >= turnsAtDrop + 2, 'two more turns');
    expect(state().phase).not.toBe('GameOver');
    const b2 = await s.connect('Ben', b.token);
    bStop = autoPlay(b2, { onError: (e) => errors.push(e) });
    b2.send({ kind: 'joinRoom', code });
    const rejoined = await b2.next('matchStart');
    expect(rejoined).toMatchObject({ gameId, yourSeat: 1 });
    expect((await b2.next('match')).events).toEqual([]); // a fresh snapshot, not a replay
    const players = [a, b2, c];
    expect(of(a, 'notice').map((m) => m.text)).toContain('Ben is back.');

    // ---------- to Game over ----------
    await runUntil(s, () => players, () => players.every((p) => gameOver(p, gameId)), 'Game over', 20_000);
    expect(room(a).away).toEqual([]);
    // Ben played his own seat again after coming back.
    const benAfter = of(b2, 'match').filter((m) => m.gameId === gameId).flatMap((m) => m.events);
    expect(benAfter.some((e) => (e.type === 'TurnStarted' || e.type === 'OrdersCommitted') && e.player === 1)).toBe(true);
    expect(errors).toEqual([]);

    // ---------- rematch: the same seats ----------
    a.send({ kind: 'rematch' });
    const again = await Promise.all(players.map((p) => p.next('matchStart')));
    expect(again.map((m) => m.yourSeat)).toEqual([0, 1, 2]);
    expect(again[0]!.gameId).not.toBe(gameId);
    expect(again[0]!.seats).toEqual(starts[0]!.seats);
    await Promise.all(players.map((p) => p.next('match')));
    const rematchSeed = host().seed;
    expect(rematchSeed).not.toBe(matchSeed);
    for (const stop of [...stops, bStop]) stop();
    await quiet(players);

    // ---------- the secrets scan: every frame every browser was sent ----------
    const sockets = [a, b, b2, c];
    const tokens = sockets.map((x) => x.token);
    const seeds = [draftSeed, matchSeed, rematchSeed].map(String);
    let matchMessages = 0;
    for (const sock of sockets) {
      expect(sock.frames().length).toBe(sock.all().length);
      for (const frame of sock.frames()) {
        for (const t of tokens) expect(frame.includes(t), `a token in ${frame.slice(0, 80)}`).toBe(false);
        for (const seed of seeds) expect(frame.includes(seed), `a seed in ${frame.slice(0, 80)}`).toBe(false);
        const m = decode<OnlineServerMessage>(frame);
        if (m.kind === 'match') {
          matchMessages++;
          expectOwnView(m.view, m.seat);
        }
        if (m.kind === 'draft' && m.session !== null) expect(m.session.seed).toBe(0n);
        if (m.kind === 'room' && m.room.lobby.lobby.turnDraft !== null) expect(m.room.lobby.lobby.turnDraft.seed).toBe(0n);
      }
    }
    expect(matchMessages).toBeGreaterThan(50);
    // Each browser saw its own seat in every match message.
    for (const [sock, seat] of [[a, 0], [b, 1], [b2, 1], [c, 2]] as const)
      for (const m of of(sock, 'match') as Of<'match'>[]) expect(m.seat).toBe(seat);
    expect(last(of(a, 'match')).gameId).toBe(again[0]!.gameId);
  }, 30_000);
});
