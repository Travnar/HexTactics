// The lobby's turn draft held by the server: computer picks and their pace, human picks, a drop cancelling it, and
// the draft seed never reaching a browser. Twins of tests/Tactics.Net.Tests (named below).
import { type LobbyAction, type OnlineServerMessage, type RoomInfo, encode } from '@shackle/protocol';
import { type DraftSession, type MatchRules, draftDone, draftOptions, draftTurn } from '@shackle/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerAi } from '../src/serverAi';
import { DRAFT_PICK_MS } from '../src/turnDraft';
import { type TestClient, type TestServer, type TestServerOptions, startTestServer } from './helpers';

let server: TestServer | null = null;
const start = async (opts: TestServerOptions = {}): Promise<TestServer> => (server = await startTestServer(opts));
afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = null;
});

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 40));
const NOT_UNDERSTOOD = "That message wasn't understood.";
const ONE_PER_MATCH: MatchRules = { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' };

type Of<K extends OnlineServerMessage['kind']> = Extract<OnlineServerMessage, { kind: K }>;
const of = <K extends OnlineServerMessage['kind']>(c: TestClient, kind: K): Of<K>[] =>
  c.all().filter((m): m is Of<K> => m.kind === kind);
const last = <T>(xs: readonly T[]): T => xs[xs.length - 1] as T;
const room = (c: TestClient): RoomInfo => last(of(c, 'room')).room;

async function act(c: TestClient, action: LobbyAction): Promise<void> {
  c.send({ kind: 'lobby', action });
  await settle();
}

type Draft = { host: TestClient; ben: TestClient; code: string };

/** Ana (host, seat 0), Ben (seat 1) and a computer (seat 2) on ridge under one per match; the draft not started. */
async function draftTable(s: TestServer): Promise<Draft> {
  const host = await s.connect('Ana');
  host.send({ kind: 'createRoom', mapId: 'ridge' });
  const code = (await host.next('room')).room.code;
  for (let i = 2; i < 8; i++) host.send({ kind: 'lobby', action: { kind: 'setKind', seat: i, seatKind: i === 2 ? 'Computer' : 'Closed' } });
  await act(host, { kind: 'setRules', rules: ONE_PER_MATCH });
  const ben = await s.connect('Ben');
  ben.send({ kind: 'joinRoom', code });
  await ben.next('room');
  await settle();
  return { host, ben, code };
}

/** Each human picks its first option on its turn (and passes once nothing fits). Returns the stop function. */
function autoPick(c: TestClient): () => void {
  return c.onMessage((m) => {
    if (m.kind !== 'draft' || m.session === null || draftTurn(m.session) !== m.seat) return;
    const options = draftOptions(m.session, m.seat);
    c.send({ kind: 'draftPick', gameId: 0, cardId: options[0] ?? null });
  });
}

/** Advances the clock a pick at a time until the server's draft is over (or `limit` steps). */
async function runDraft(s: TestServer, code: string, limit = 200): Promise<void> {
  for (let i = 0; i < limit; i++) {
    const d = s.registry.find(code)!.lobby.turnDraft;
    if (d === null || draftDone(d)) return;
    s.clock.advance(DRAFT_PICK_MS);
    await settle();
  }
}

describe('the turn draft online', () => {
  it('online turn draft with a computer seat completes and sets every army', async () => {
    // OnlineTurnDraft_WithComputerSeat_Completes
    const s = await start({ manualTimers: true });
    const { host, ben, code } = await draftTable(s);
    const picks = vi.spyOn(ServerAi.prototype, 'draftPick');
    // The pick order is a seeded shuffle: try fresh drafts until the computer picks first, to check its pace.
    for (let tries = 0; ; tries++) {
      await act(host, { kind: 'startTurnDraft' });
      const d = s.registry.find(code)!.lobby.turnDraft as DraftSession;
      if (draftTurn(d) === 2) break;
      expect(tries).toBeLessThan(60);
      await act(host, { kind: 'setRules', rules: { ...ONE_PER_MATCH, rounds: 11 + (tries % 2) } }); // cancels it
    }
    const first = last(of(host, 'draft'));
    expect(first.gameId).toBe(0);
    expect(first.seat).toBe(0);
    expect(last(of(ben, 'draft')).seat).toBe(1);
    expect(last(of(host, 'thinking'))).toEqual({ kind: 'thinking', gameId: 0, seat: 2 });

    // The computer picks DRAFT_PICK_MS after the draft changed, not sooner.
    const before = of(host, 'draft').length;
    s.clock.advance(DRAFT_PICK_MS - 1);
    await settle();
    expect(of(host, 'draft')).toHaveLength(before);
    s.clock.advance(1);
    await settle();
    expect(of(host, 'draft')).toHaveLength(before + 1);
    expect(last(of(host, 'draft')).session!.log[0]?.seat).toBe(2);

    const stops = [autoPick(host), autoPick(ben)];
    // Whoever's turn it is now: humans answer at once, the computer after its pause.
    const now = last(of(host, 'draft')).session!;
    if (draftTurn(now) === 0) host.send({ kind: 'draftPick', gameId: 0, cardId: draftOptions(now, 0)[0] ?? null });
    if (draftTurn(now) === 1) ben.send({ kind: 'draftPick', gameId: 0, cardId: draftOptions(now, 1)[0] ?? null });
    await settle();
    await runDraft(s, code);
    for (const stop of stops) stop();

    const lobby = s.registry.find(code)!.lobby;
    expect(draftDone(lobby.turnDraft!)).toBe(true);
    for (const seat of [0, 1, 2]) expect(lobby.seats[seat]!.army.length).toBeGreaterThan(0);
    expect(draftDone(last(of(ben, 'draft')).session!)).toBe(true);
    // Every computer pick used the draft seed times 100 plus the picks so far.
    const seed = lobby.turnDraft!.seed;
    expect(picks.mock.calls.length).toBeGreaterThan(0);
    for (const [session, seat, pickSeed] of picks.mock.calls) {
      expect(seat).toBe(2);
      expect(pickSeed).toBe(seed * 100n + BigInt(session.log.length));
    }

    // Then the lobby goes on to Ready and Start.
    await act(host, { kind: 'setReady', ready: true });
    await act(ben, { kind: 'setReady', ready: true });
    host.send({ kind: 'lobby', action: { kind: 'startMatch' } });
    const [a, b] = await Promise.all([host.next('matchStart'), ben.next('matchStart')]);
    expect(a.seats).toHaveLength(3);
    expect(b.yourSeat).toBe(1);
  });

  it('an out-of-turn pick is refused', async () => {
    // OutOfTurnPick_Refused
    const s = await start({ manualTimers: true });
    const { host, ben, code } = await draftTable(s);
    ben.send({ kind: 'draftPick', gameId: 0, cardId: 'warden_halveth' });
    expect((await ben.next('lobbyRefused')).reason).toBe('No draft is running.');

    await act(host, { kind: 'startTurnDraft' });
    const d = s.registry.find(code)!.lobby.turnDraft as DraftSession;
    const turn = draftTurn(d);
    const waiting = [host, ben].filter((_, seat) => seat !== turn);
    for (const c of waiting) {
      c.send({ kind: 'draftPick', gameId: 0, cardId: draftOptions(d, turn as number)[0] as string });
      expect((await c.next('lobbyRefused')).reason).toBe("It isn't your pick.");
      c.send({ kind: 'draftPick', gameId: 0, cardId: null });
      expect((await c.next('lobbyRefused')).reason).toBe("It isn't your pick.");
    }
    // A malformed pick isn't understood.
    for (const bad of [{ gameId: 0, cardId: 7 }, { gameId: 'x', cardId: null }, { cardId: null }]) {
      host.send({ kind: 'draftPick', ...bad });
      expect((await host.next('lobbyRefused')).reason).toBe(NOT_UNDERSTOOD);
    }
    await settle();
    expect(s.registry.find(code)!.lobby.turnDraft).toBe(d);
    for (const c of waiting) expect(of(c, 'lobbyRefused').every((r) => r.reason !== '')).toBe(true);
  });

  it('a player dropping during the draft cancels it with a notice', async () => {
    // ClientDisconnect_DuringDraft_CancelsWithNotice
    const s = await start({ manualTimers: true });
    const { host, ben, code } = await draftTable(s);
    await act(host, { kind: 'startTurnDraft' });
    expect(s.registry.find(code)!.lobby.turnDraft).not.toBeNull();
    ben.ws.terminate();
    await ben.closed;
    expect(await host.next('notice')).toEqual({ kind: 'notice', text: 'Ben left, so the draft was cancelled.' });
    const r = s.registry.find(code)!;
    expect(r.lobby.turnDraft).toBeNull();
    expect(last(of(host, 'draft'))).toEqual({ kind: 'draft', gameId: 0, seat: 0, session: null });
    expect(room(host).lobby.lobby.turnDraft).toBeNull();
    expect(r.lobby.seats.every((s) => s.army.length === 0)).toBe(true);

    // Nothing is left running: the computer makes no pick.
    const drafts = of(host, 'draft').length;
    s.clock.advance(DRAFT_PICK_MS * 5);
    await settle();
    expect(of(host, 'draft')).toHaveLength(drafts);
    expect(last(of(host, 'thinking'))?.seat ?? null).toBeNull();

    // Leaving by message cancels it the same way.
    const cy = await s.connect('Cy');
    cy.send({ kind: 'joinRoom', code });
    await cy.next('room');
    await act(host, { kind: 'startTurnDraft' });
    expect(r.lobby.turnDraft).not.toBeNull();
    cy.send({ kind: 'leaveRoom' });
    expect((await host.next('notice')).text).toBe('Cy left, so the draft was cancelled.');
    expect(r.lobby.turnDraft).toBeNull();
  });

  it('no draft message carries the seed', async () => {
    const s = await start({ manualTimers: true });
    const { host, ben, code } = await draftTable(s);
    const stops = [autoPick(host), autoPick(ben)];
    await act(host, { kind: 'startTurnDraft' });
    const seed = s.registry.find(code)!.lobby.turnDraft!.seed;
    expect(seed).not.toBe(0n);
    await runDraft(s, code);
    for (const stop of stops) stop();
    for (const c of [host, ben]) {
      const drafts = of(c, 'draft');
      expect(drafts.length).toBeGreaterThan(1);
      for (const m of drafts) expect(m.session?.seed ?? 0n).toBe(0n);
      for (const m of of(c, 'room')) expect(m.room.lobby.lobby.turnDraft?.seed ?? 0n).toBe(0n);
      const wire = encode(c.all());
      expect(wire).not.toContain(`"$big":"${seed}"`);
      expect(wire).not.toContain(String(seed));
    }
  });
});
