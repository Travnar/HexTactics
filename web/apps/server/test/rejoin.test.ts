// Dropping out mid-match and getting back in: away seats the computer plays, rejoining by the browser's token after
// the current activation, seat requests the host answers, and the host leaving. Several cases are twins of
// tests/Tactics.Net.Tests/SessionTests.cs (named below). Also the Task 7 carry-forwards: the heartbeat and hello
// timeout, pacing on rejoin, kicking an away seat, a host change when the host leaves, and no timers in an empty room.
import { encode, seatToAct } from '@shackle/protocol';
import { type Command, type GameState, activePlayer, endActivation, observerView, viewFor } from '@shackle/rules';
import { afterEach, describe, expect, it } from 'vitest';
import { AI_MIN_THINK_MS, CATCH_UP_MAX_MS } from '../src/matchHost';
import type { Member } from '../src/room';
import { ROOM_IDLE_MS } from '../src/rooms';
import {
  type Of, type Table, type TestClient, type TestServer, type TestServerOptions, last, of, orders, room, settle, startMatch,
  startTestServer, table,
} from './helpers';

let server: TestServer | null = null;
const start = async (opts: TestServerOptions = {}): Promise<TestServer> => (server = await startTestServer(opts));
afterEach(async () => {
  await server?.close();
  server = null;
});

const NOT_YOUR_SEAT = "That isn't your seat.";
const NOT_HOST = 'Only the host can do that.';
const IN_MATCH = 'That room is playing a match.';
const BLOCKED = "You can't join this room.";
const DECLINED = 'The host declined.';
const dropped = (name: string): string => `${name} dropped out; the computer plays their seat.`;
const back = (name: string): string => `${name} is back.`;

const notices = (c: TestClient): string[] => of(c, 'notice').map((m) => m.text);
const matchesOf = (c: TestClient, gameId: number): Of<'match'>[] => of(c, 'match').filter((m) => m.gameId === gameId);

/** Each client's `match` messages it has acked so far; `ackAll` sends `playbackDone` for the rest. */
const acked = new WeakMap<TestClient, number>();
function ackAll(...cs: TestClient[]): void {
  for (const c of cs) {
    const ms = of(c, 'match');
    for (const m of ms.slice(acked.get(c) ?? 0)) c.send({ kind: 'playbackDone', gameId: m.gameId });
    acked.set(c, ms.length);
  }
}

const stateOf = (s: TestServer, code: string): GameState => s.registry.find(code)!.match!.state;

/**
 * The humans play (orders, then ending each activation at once) until `done` holds for the real state. No computer
 * seat may be in the match, so nothing else moves.
 */
async function playUntil(s: TestServer, t: Table, gameId: number, done: (st: GameState) => boolean): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const st = stateOf(s, t.code);
    if (done(st)) return;
    const seat = seatToAct(st);
    if (seat === null) throw new Error('the match ended first');
    const c = t.humans[seat] as TestClient;
    const command: Command = st.phase === 'AssignOrders' ? orders(seat) : endActivation(seat);
    c.send({ kind: 'command', gameId, command });
    await settle();
  }
  throw new Error('never got there');
}

/** A rejoin: a new socket with the same browser id joins by code; resolves once it has its seat's match message. */
async function rejoin(s: TestServer, name: string, token: string, code: string): Promise<TestClient> {
  const c = await s.connect(name, token);
  c.send({ kind: 'joinRoom', code });
  await c.next('match');
  await settle();
  return c;
}

describe('dropping out and rejoining', () => {
  it("a dropped player's seat is played by the computer and shown away", async () => {
    // Disconnect_ComputerTakesTheSeat, Disconnect_ClientsSeeTheSeatAway
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const [ben] = t.guests as [TestClient];
    ben.ws.terminate();
    await settle();
    expect(notices(t.host)).toEqual([dropped('Ben')]);
    const info = room(t.host);
    expect(info.away).toEqual([1]);
    expect(info.inMatch).toBe(true);
    expect(info.lobby.lobby.seats[1]).toMatchObject({ kind: 'Human', name: 'Ben', away: true });
    // The computer gives seat 1 its orders once Ana has caught up.
    ackAll(t.host);
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    await settle();
    expect(stateOf(s, t.code).orders.has(1)).toBe(true);
    expect(last(matchesOf(t.host, gameId)).view.orders.has(1)).toBe(true);
    expect(s.registry.find(t.code)).toBeDefined();
  });

  it('rejoin with the seat token takes the seat back after the current activation', async () => {
    // Rejoin_TakesTheSeatBack, Rejoin_DuringOwnActivation_WaitsForItsEnd, SeatsChanged_OnDropOutAndOnHandingBack,
    // Rejoin_DuringOwnActivation_TheClientSeesItsSeatStillAway
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const token = t.guests[0]!.token;

    // Outside the seat's own activation the seat comes straight back.
    t.guests[0]!.ws.terminate();
    await settle();
    const ben = await rejoin(s, 'Ben', token, t.code);
    const info = room(ben);
    expect(info).toMatchObject({ yourSeat: 1, inMatch: true, gameId, away: [], requests: [] });
    expect(room(t.host).away).toEqual([]);
    const start1 = of(ben, 'matchStart')[0]!;
    expect(start1).toMatchObject({ gameId, mapId: 'ridge', yourSeat: 1 });
    expect(start1.seats.map((x) => x.computer)).toEqual([false, false]);
    const snap = of(ben, 'match')[0]!;
    expect(snap).toMatchObject({ gameId, seat: 1, events: [] });
    expect(snap.view).toEqual(viewFor(stateOf(s, t.code), 1));
    // room, then matchStart, then the snapshot
    const kinds = ben.all().map((m) => m.kind).filter((k) => k === 'room' || k === 'matchStart' || k === 'match');
    expect(kinds.slice(0, 3)).toEqual(['room', 'matchStart', 'match']);
    expect(notices(t.host)).toEqual([dropped('Ben'), back('Ben')]);
    expect(notices(ben)).toEqual([back('Ben')]);
    // The computer no longer plays seat 1.
    ackAll(t.host, ben);
    await settle();
    s.clock.advance(CATCH_UP_MAX_MS * 2);
    await settle();
    expect(stateOf(s, t.code).orders.has(1)).toBe(false);
    const humans = [t.host, ben];
    const tb: Table = { ...t, guests: [ben], humans };

    // In the seat's own activation, the computer finishes it first.
    await playUntil(s, tb, gameId, (st) => st.phase === 'Turns' && activePlayer(st) === 1);
    ben.ws.terminate();
    await settle();
    expect(room(t.host).away).toEqual([1]);
    ackAll(t.host);
    await settle();
    const again = await rejoin(s, 'Ben', token, t.code);
    expect(room(again)).toMatchObject({ yourSeat: 1, away: [1] }); // still away: it can't act yet
    expect(of(again, 'matchStart')[0]!.seats[1]!.computer).toBe(true);
    expect(last(notices(t.host))).toBe(back('Ben'));
    again.send({ kind: 'command', gameId, command: endActivation(1) });
    expect((await again.next('refused')).error).toBe(NOT_YOUR_SEAT);

    // The computer plays the activation out; the seat is handed back when it ends, and everyone is told.
    let handedBack: GameState | null = null;
    const stop = again.onMessage((m) => {
      if (m.kind === 'room' && m.room.away.length === 0 && handedBack === null) handedBack = stateOf(s, t.code);
    });
    const steps = matchesOf(again, gameId).length;
    for (let i = 0; i < 40 && handedBack === null; i++) {
      ackAll(t.host, again);
      await settle();
      s.clock.advance(AI_MIN_THINK_MS);
      await settle();
    }
    stop();
    expect(handedBack).not.toBeNull();
    const at = handedBack as unknown as GameState;
    expect(at.phase === 'Turns' && activePlayer(at) === 1).toBe(false);
    expect(matchesOf(again, gameId).length).toBeGreaterThan(steps); // the computer did act for seat 1 meanwhile
    expect(room(t.host).away).toEqual([]);
    expect(room(t.host).lobby.lobby.seats[1]!.away).toBe(false);

    // Ben plays his next activation himself.
    const tb2: Table = { ...t, guests: [again], humans: [t.host, again] };
    await playUntil(s, tb2, gameId, (st) => st.phase !== 'Turns' || activePlayer(st) === 1);
    if (stateOf(s, t.code).phase === 'Turns') {
      again.send({ kind: 'command', gameId, command: endActivation(1) });
      await settle();
      expect(of(again, 'refused')).toHaveLength(1);
    }
  });

  it('leaving mid-match is like dropping out', async () => {
    // Leave_IsLikeDroppingOut
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 0 });
    await startMatch(t);
    await settle();
    const [ben] = t.guests as [TestClient];
    ben.send({ kind: 'leaveRoom' });
    await settle();
    expect(notices(t.host)).toEqual([dropped('Ben')]);
    expect(room(t.host).away).toEqual([1]);
    ackAll(t.host);
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    await settle();
    expect(stateOf(s, t.code).orders.has(1)).toBe(true);
    // The same browser can come back in on the same connection.
    ben.send({ kind: 'joinRoom', code: t.code });
    await settle();
    expect(room(ben)).toMatchObject({ yourSeat: 1 });
    expect(room(t.host).away).toEqual([]);
  });

  it('a newcomer asks for a seat; the host approves or declines', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const benToken = t.guests[0]!.token;
    t.guests[0]!.ws.terminate();
    await settle();

    const bea = await s.connect('Bea');
    bea.send({ kind: 'joinRoom', code: t.code });
    await bea.next('match');
    await settle();
    expect(room(bea)).toMatchObject({ yourSeat: null, inMatch: true, away: [1], requests: [] });
    expect(of(bea, 'matchStart')[0]).toMatchObject({ gameId, yourSeat: null });
    expect(of(bea, 'match')[0]!.view).toEqual(observerView(stateOf(s, t.code)));

    // Bad requests.
    bea.send({ kind: 'requestSeat', seat: 0 });
    expect((await bea.next('lobbyRefused')).reason).toBe("That seat isn't away.");
    bea.send({ kind: 'requestSeat', seat: 'one' });
    expect((await bea.next('lobbyRefused')).reason).toBe("That message wasn't understood.");
    t.host.send({ kind: 'requestSeat', seat: 1 });
    expect((await t.host.next('lobbyRefused')).reason).toBe('You already have a seat.');

    // The host sees the request (by name and seat, never a token) and declines it.
    bea.send({ kind: 'requestSeat', seat: 1 });
    await settle();
    const [req] = room(t.host).requests;
    expect(room(t.host).requests).toEqual([{ id: req!.id, name: 'Bea', seat: 1 }]);
    expect(room(bea).requests).toEqual([]);
    bea.send({ kind: 'lobby', action: { kind: 'answerRequest', requestId: req!.id, approve: true } });
    expect((await bea.next('lobbyRefused')).reason).toBe(NOT_HOST);
    t.host.send({ kind: 'lobby', action: { kind: 'answerRequest', requestId: req!.id + 99, approve: true } });
    expect((await t.host.next('lobbyRefused')).reason).toBe('No such request.');
    t.host.send({ kind: 'lobby', action: { kind: 'answerRequest', requestId: req!.id, approve: false } });
    await settle();
    expect(notices(bea)).toContain(DECLINED);
    expect(room(t.host).requests).toEqual([]);
    expect(room(bea).yourSeat).toBeNull();

    // Asked again and approved: Bea gets the seat as a rejoin does.
    bea.send({ kind: 'requestSeat', seat: 1 });
    await settle();
    const [req2] = room(t.host).requests;
    t.host.send({ kind: 'lobby', action: { kind: 'answerRequest', requestId: req2!.id, approve: true } });
    await settle();
    expect(room(bea)).toMatchObject({ yourSeat: 1, away: [] });
    expect(room(t.host).requests).toEqual([]);
    expect(last(of(bea, 'matchStart'))).toMatchObject({ gameId, yourSeat: 1 });
    expect(last(of(bea, 'match'))).toMatchObject({ gameId, seat: 1, events: [] });
    // The seat is Bea's now, under her name.
    expect(last(notices(t.host))).toBe("Bea takes over Ben's seat.");
    expect(room(t.host).lobby.lobby.seats[1]).toMatchObject({ name: 'Bea', away: false });
    expect(last(of(bea, 'matchStart')).seats[1]!.name).toBe('Bea');
    bea.send({ kind: 'command', gameId, command: orders(1) });
    await settle();
    expect(stateOf(s, t.code).orders.has(1)).toBe(true);
    expect(of(bea, 'refused')).toEqual([]);

    // The seat's claim moved to Bea's browser: Ben's old token gets no seat, Bea's gets it back.
    const beaToken = bea.token;
    const old = await s.connect('Ben', benToken);
    old.send({ kind: 'joinRoom', code: t.code });
    expect((await old.next('lobbyRefused')).reason).toBe(IN_MATCH); // every seat is a connected human
    bea.ws.terminate();
    await settle();
    old.send({ kind: 'joinRoom', code: t.code });
    await old.next('match');
    await settle();
    expect(room(old).yourSeat).toBeNull();
    const bea2 = await rejoin(s, 'Bea', beaToken, t.code);
    expect(room(bea2).yourSeat).toBe(1);

    // No message to anyone carries a token.
    for (const c of [t.host, bea, old, bea2])
      for (const m of c.all()) for (const tok of [benToken, beaToken, t.host.token]) expect(encode(m)).not.toContain(tok);
  });

  it('a new name mid-match without a request is not seated', async () => {
    // NewNameMidMatch_IsRefused. A difference from the C# twin, which always refuses a new name: here it is refused only
    // while every match seat is a connected human's (or 8 people are connected); otherwise it joins without a seat, to
    // watch and ask for an away seat. Either way it is never seated by its name.
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    // Every seat is a connected human: there is nothing to ask for.
    const di = await s.connect('Ben'); // the same name, another browser: no name matching
    di.send({ kind: 'joinRoom', code: t.code });
    expect((await di.next('lobbyRefused')).reason).toBe(IN_MATCH);

    t.guests[0]!.ws.terminate();
    await settle();
    di.send({ kind: 'joinRoom', code: t.code });
    await di.next('match');
    await settle();
    expect(room(di).yourSeat).toBeNull();
    expect(room(di).away).toEqual([1]);
    expect(s.registry.find(t.code)!.lobby.seats[1]).toMatchObject({ name: 'Ben', away: true, peer: null });
    di.send({ kind: 'command', gameId, command: orders(1) });
    expect((await di.next('refused')).error).toBe(NOT_YOUR_SEAT);
    expect(stateOf(s, t.code).orders.has(1)).toBe(false);
    expect(notices(t.host)).not.toContain(back('Ben'));
  });

  it('the host leaving mid-match hands the host to the next human and the match goes on', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 2, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const [ben, cy] = t.guests as [TestClient, TestClient];
    const anaToken = t.host.token;
    t.host.ws.terminate();
    await settle();
    expect(room(ben)).toMatchObject({ hostSeat: 1, inMatch: true, away: [0] });
    expect(room(cy).hostSeat).toBe(1);
    expect(notices(ben)).toEqual([dropped('Ana')]);
    // The match goes on.
    ben.send({ kind: 'command', gameId, command: orders(1) });
    cy.send({ kind: 'command', gameId, command: orders(2) });
    await settle();
    expect(stateOf(s, t.code).orders.has(1)).toBe(true);
    expect(stateOf(s, t.code).orders.has(2)).toBe(true);
    // Requests now go to Ben.
    const dee = await s.connect('Dee');
    dee.send({ kind: 'joinRoom', code: t.code });
    await dee.next('match');
    dee.send({ kind: 'requestSeat', seat: 0 });
    await settle();
    expect(room(ben).requests.map((r) => r.name)).toEqual(['Dee']);
    expect(room(cy).requests).toEqual([]);
    // Ana coming back by token takes her seat but not the host back, and Dee's request for it goes.
    const ana = await rejoin(s, 'Ana', anaToken, t.code);
    expect(room(ana)).toMatchObject({ yourSeat: 0, hostSeat: 1 });
    expect(room(ben).requests).toEqual([]);
    ben.send({ kind: 'rematch' });
    await settle();
    expect(of(ana, 'matchStart').map((m) => m.gameId === gameId)).toEqual([true, false]);
    expect(last(of(dee, 'matchStart')).yourSeat).toBeNull();
  });
});

describe('Task 7 carry-forwards', () => {
  it('a socket that stops answering pings is dropped, and its seat goes away', async () => {
    const s = await start({ manualTimers: true, helloTimeoutMs: 0 });
    const t = await table(s, { guests: 1, computers: 0 });
    await startMatch(t);
    await settle();
    const [ben] = t.guests as [TestClient];
    s.beat(); // everyone is pinged; both answer
    await settle();
    s.beat();
    await settle();
    expect(ben.isOpen()).toBe(true);
    ben.ws.pause(); // a half-open connection: it reads nothing, so it never answers a ping
    s.beat();
    await settle();
    expect(notices(t.host)).toEqual([]);
    s.beat(); // no answer since the last ping: cut off, and dropped out the usual way
    expect((await t.host.next('notice')).text).toBe(dropped('Ben'));
    expect(room(t.host).away).toEqual([1]);
    await settle(); // Ana's answer to that last ping can reach the server after Ben's notice reaches her
    s.beat();
    await settle();
    expect(t.host.isOpen()).toBe(true); // Ana answers every ping and stays
    ben.ws.resume();
  });

  it('a socket that never says hello is closed', async () => {
    const s = await start({ manualTimers: true, helloTimeoutMs: 50 });
    const quiet = await s.open();
    const ana = await s.connect('Ana');
    s.clock.advance(49);
    await settle();
    expect(quiet.isOpen()).toBe(true);
    s.clock.advance(1);
    expect((await quiet.next('goodbye')).reason).toBe('Say hello first.');
    await quiet.closed;
    s.clock.advance(10_000);
    await settle();
    expect(ana.isOpen()).toBe(true);
  });

  it("a rejoining browser's snapshot is waited for before the computer moves", async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 1 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const token = t.guests[0]!.token;
    t.guests[0]!.ws.terminate();
    await settle();
    ackAll(t.host);
    await settle();
    expect(last(of(t.host, 'thinking'))).toMatchObject({ seat: 1 }); // the computer is about to order for Ben
    const ben = await rejoin(s, 'Ben', token, t.code);
    s.clock.advance(CATCH_UP_MAX_MS - 1);
    await settle();
    // Ben owes an ack for his snapshot: nothing moved, and seat 1 is his again.
    expect(stateOf(s, t.code).orders.size).toBe(0);
    ackAll(ben);
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    await settle();
    const st = stateOf(s, t.code);
    expect(st.orders.has(2)).toBe(true);
    expect(st.orders.has(1)).toBe(false);
    expect(matchesOf(ben, gameId).length).toBe(2);
  });

  it("the host's kick of an away seat mid-match blocks its browser", async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 2, computers: 0 });
    await startMatch(t);
    await settle();
    const [ben, cy] = t.guests as [TestClient, TestClient];
    ben.ws.terminate();
    await settle();
    t.host.send({ kind: 'lobby', action: { kind: 'kick', seat: 1 } });
    await settle();
    expect(of(t.host, 'lobbyRefused')).toEqual([]);
    expect(room(t.host).away).toEqual([1]); // the computer goes on playing it
    const again = await s.connect('Ben', ben.token);
    again.send({ kind: 'joinRoom', code: t.code });
    expect((await again.next('lobbyRefused')).reason).toBe(BLOCKED);
    // A connected player can't be removed mid-match (Kick_DuringMatch_IsRefused): only a seat whose player is away.
    t.host.send({ kind: 'lobby', action: { kind: 'kick', seat: 2 } });
    expect((await t.host.next('lobbyRefused')).reason).toBe('Not during a match.');
    expect(cy.isOpen()).toBe(true);
    expect(room(t.host).away).toEqual([1]);
    // Others' lobby actions are still refused mid-match, and the host's seat can't be kicked.
    t.host.send({ kind: 'lobby', action: { kind: 'kick', seat: 0 } });
    expect((await t.host.next('lobbyRefused')).reason).toBe("That's the host's seat.");
    t.host.send({ kind: 'lobby', action: { kind: 'setTeam', seat: 1, team: 3 } });
    expect((await t.host.next('lobbyRefused')).reason).toBe('Not during a match.');
    // A newcomer may still ask for a kicked player's seat.
    const di = await s.connect('Di');
    di.send({ kind: 'joinRoom', code: t.code });
    await di.next('match');
    di.send({ kind: 'requestSeat', seat: 1 });
    await settle();
    expect(room(t.host).requests.map((r) => r.seat)).toEqual([1]);
  });

  it('a host change when the host leaves is broadcast', async () => {
    const s = await start();
    const sent = new Map<number, unknown[]>();
    const member = (id: number, name: string): Member => {
      sent.set(id, []);
      return { id, name, token: `${id}`.padStart(32, '0'), send: (m) => void sent.get(id)!.push(m), goodbye: () => {} };
    };
    const ana = member(901, 'Ana');
    const ben = member(902, 'Ben');
    const r = s.registry.create(ana, 'ridge');
    r.act(ana, { kind: 'setKind', seat: 1, seatKind: 'Open' });
    expect(r.join(ben)).toBeNull();
    const before = sent.get(902)!.length;
    r.leave(ana);
    const msgs = sent.get(902)!.slice(before) as { kind: string; room: { hostSeat: number } }[];
    expect(msgs.filter((m) => m.kind === 'room').map((m) => m.room.hostSeat)).toEqual([1]);
    r.close();
  });

  it('a room whose last human dropped mid-match runs no timers and waits for them', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 0, computers: 1 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    t.host.send({ kind: 'command', gameId, command: orders(0) });
    await settle();
    ackAll(t.host);
    await settle();
    expect(last(of(t.host, 'thinking'))).toMatchObject({ seat: 1 }); // the computer is thinking for its own seat
    expect(s.clock.pending()).toBeGreaterThan(0);
    const token = t.host.token;
    t.host.ws.terminate();
    await settle();
    expect(s.clock.pending()).toBe(0);
    const r = s.registry.find(t.code)!;
    expect(r.inMatch).toBe(true);
    const moved = r.match!.state;
    s.clock.advance(CATCH_UP_MAX_MS * 4);
    expect(r.match!.state).toBe(moved);
    // Ana comes back and the match picks up.
    const ana = await rejoin(s, 'Ana', token, t.code);
    expect(room(ana)).toMatchObject({ yourSeat: 0, hostSeat: 0, gameId });
    ackAll(ana);
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    await settle();
    expect(r.match!.state.orders.has(1)).toBe(true);
    // Left for good, the room goes after the idle time.
    ana.ws.terminate();
    await settle();
    s.clock.advance(ROOM_IDLE_MS);
    s.registry.sweep();
    expect(s.registry.find(t.code)).toBeUndefined();
    expect(s.clock.pending()).toBe(0);
  });
});

describe('Task 7 review fixes', () => {
  it('back to the lobby keeps the seat of a player who came back during their activation', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const token = t.guests[0]!.token;
    await playUntil(s, t, gameId, (st) => st.phase === 'Turns' && activePlayer(st) === 1);
    t.guests[0]!.ws.terminate();
    await settle();
    const ben = await rejoin(s, 'Ben', token, t.code);
    expect(room(ben)).toMatchObject({ yourSeat: 1, away: [1] }); // waiting for the computer to end the activation
    t.host.send({ kind: 'backToLobby' });
    await settle();
    expect(room(ben)).toMatchObject({ yourSeat: 1, inMatch: false, away: [], hostSeat: 0 });
    expect(room(t.host).lobby.lobby.seats[1]).toMatchObject({ kind: 'Human', name: 'Ben', away: false });
    expect(s.registry.find(t.code)!.lobby.seats[1]!.peer).not.toBeNull();
  });

  it('the same browser joining again mid-match takes its seat over from the old socket', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const [old] = t.guests as [TestClient];
    // The old socket is still open (a wifi blip the server hasn't noticed yet) when the browser comes back.
    const ben = await s.connect('Ben', old.token);
    ben.send({ kind: 'joinRoom', code: t.code });
    expect((await old.next('goodbye')).reason).toBe('You joined from somewhere else.');
    await old.closed;
    await ben.next('match');
    await settle();
    expect(room(ben)).toMatchObject({ yourSeat: 1, away: [] });
    expect(of(ben, 'matchStart')[0]).toMatchObject({ gameId, yourSeat: 1 });
    expect(of(ben, 'match')[0]).toMatchObject({ gameId, seat: 1, events: [] });
    expect(notices(t.host)).toEqual([]);
    expect(room(t.host).away).toEqual([]);
    const r = s.registry.find(t.code)!;
    expect(r.members).toHaveLength(2);
    expect(r.lobby.seats.filter((x) => x.name === 'Ben')).toHaveLength(1);
    // One viewer for the seat: Ben's command is applied, and pacing waits on him alone.
    ben.send({ kind: 'command', gameId, command: orders(1) });
    await settle();
    expect(stateOf(s, t.code).orders.has(1)).toBe(true);
    expect(of(ben, 'refused')).toEqual([]);
  });

  it('the same browser joining again in the lobby takes its seat over from the old socket', async () => {
    const s = await start();
    const t = await table(s, { guests: 1, computers: 0, ready: false });
    const [old] = t.guests as [TestClient];
    const ben = await s.connect('Ben', old.token);
    ben.send({ kind: 'joinRoom', code: t.code });
    expect((await old.next('goodbye')).reason).toBe('You joined from somewhere else.');
    await settle();
    expect(room(ben)).toMatchObject({ yourSeat: 1, inMatch: false });
    const r = s.registry.find(t.code)!;
    expect(r.members).toHaveLength(2);
    expect(r.lobby.seats.filter((x) => x.kind === 'Human').map((x) => x.name)).toEqual(['Ana', 'Ben']);
    expect(notices(t.host)).toEqual([]);
    ben.send({ kind: 'lobby', action: { kind: 'setReady', ready: false } });
    await settle();
    expect(of(ben, 'lobbyRefused')).toEqual([]);
    // The host doing it keeps the host.
    const ana = await s.connect('Ana', t.host.token);
    ana.send({ kind: 'joinRoom', code: t.code });
    expect((await t.host.next('goodbye')).reason).toBe('You joined from somewhere else.');
    await settle();
    expect(room(ana)).toMatchObject({ yourSeat: 0, hostSeat: 0 });
    ana.send({ kind: 'lobby', action: { kind: 'setKind', seat: 3, seatKind: 'Open' } });
    await settle();
    expect(of(ana, 'lobbyRefused')).toEqual([]);
  });

  it('hostSeat is null while nobody is host', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 0, computers: 1 });
    await startMatch(t);
    await settle();
    t.host.ws.terminate();
    await settle();
    expect(s.registry.find(t.code)!.hostSeat).toBeNull();
    const bea = await s.connect('Bea'); // in as a watcher: the computer seat and Ana's away seat can't be all humans
    bea.send({ kind: 'joinRoom', code: t.code });
    await bea.next('match');
    await settle();
    expect(room(bea)).toMatchObject({ yourSeat: null, hostSeat: null, away: [0] });
  });

  it("kicking an away seat also removes its browser if it is here without a seat", async () => {
    // Unreachable over sockets today (a browser with a seat's token always takes that seat back or over), so the room is
    // driven directly: the kick must still remove every connection of the blocked browser.
    const s = await start({ manualTimers: true });
    const sent = new Map<number, { kind: string; reason?: string }[]>();
    const member = (id: number, name: string, token: string): Member => {
      sent.set(id, []);
      return {
        id, name, token,
        send: (m) => void sent.get(id)!.push(m as { kind: string }),
        goodbye: (reason) => void sent.get(id)!.push({ kind: 'goodbye', reason }),
      };
    };
    const ana = member(911, 'Ana', 'a'.repeat(32));
    const ben = member(912, 'Ben', 'b'.repeat(32));
    const r = s.registry.create(ana, 'ridge');
    for (let i = 1; i < 8; i++) r.act(ana, { kind: 'setKind', seat: i, seatKind: i === 1 ? 'Open' : 'Closed' });
    expect(r.join(ben)).toBeNull();
    for (const m of [ana, ben]) {
      expect(r.act(m, { kind: 'setArmy', cardIds: ['warden_halveth', 'chainspeaker_orra'] })).toBeNull();
      expect(r.act(m, { kind: 'setReady', ready: true })).toBeNull();
    }
    expect(r.act(ana, { kind: 'startMatch' })).toBeNull();
    r.leave(ben);
    const watcher = member(913, 'Ben', ben.token);
    r.members.push(watcher); // the same browser, here without a seat
    expect(r.act(ana, { kind: 'kick', seat: 1 })).toBeNull();
    expect(r.members).toEqual([ana]);
    expect(sent.get(913)!.filter((m) => m.kind === 'goodbye')).toEqual([{ kind: 'goodbye', reason: 'The host removed you from the lobby.' }]);
    expect(r.isBlocked(ben.token)).toBe(true);
    r.close();
  });
});
