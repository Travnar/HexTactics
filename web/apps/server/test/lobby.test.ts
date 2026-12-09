// Lobby actions over real WebSockets: who may do what, kick and its token block, new link and the host moving on.
import * as lobby from '@shackle/lobby';
import type { LobbyAction, RoomInfo } from '@shackle/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGameData } from '../src/data';
import { type TestClient, type TestServer, startTestServer } from './helpers';

let server: TestServer | null = null;
const start = async (): Promise<TestServer> => (server = await startTestServer());
afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = null;
});

const NOT_HOST = 'Only the host can do that.';
const NOT_UNDERSTOOD = "That message wasn't understood.";
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 60));

/** The newest `room` message a client has been sent. */
function room(c: TestClient): RoomInfo {
  const rooms = c.all().filter((m) => m.kind === 'room');
  return (rooms[rooms.length - 1] as { room: RoomInfo }).room;
}
/** Sends a lobby action and waits for the dust to settle. */
async function act(c: TestClient, action: LobbyAction): Promise<void> {
  c.send({ kind: 'lobby', action });
  await settle();
}
/** Sends a lobby action that is refused; returns the reason. */
async function refused(c: TestClient, action: LobbyAction | Record<string, unknown>): Promise<string> {
  c.send({ kind: 'lobby', action });
  return (await c.next('lobbyRefused')).reason;
}

/** A host and `names.length` guests in one room. */
async function lobbyOf(s: TestServer, ...names: string[]): Promise<{ host: TestClient; guests: TestClient[]; code: string }> {
  const host = await s.connect('Ana');
  host.send({ kind: 'createRoom', mapId: 'ridge' });
  const code = (await host.next('room')).room.code;
  for (let i = 2; i <= names.length; i++) host.send({ kind: 'lobby', action: { kind: 'setKind', seat: i, seatKind: 'Open' } });
  await settle();
  const guests: TestClient[] = [];
  for (const n of names) {
    const g = await s.connect(n);
    g.send({ kind: 'joinRoom', code });
    await g.next('room');
    guests.push(g);
  }
  await settle();
  return { host, guests, code };
}

const ARMY = ['warden_halveth', 'chainspeaker_orra'];

describe('lobby actions', () => {
  it('only the host can change seats, map and rules', async () => {
    const s = await start();
    const { host, guests: [ben] } = await lobbyOf(s, 'Ben');
    const hostOnly: LobbyAction[] = [
      { kind: 'setKind', seat: 2, seatKind: 'Computer' },
      { kind: 'setTeam', seat: 1, team: 3 },
      { kind: 'setMap', mapId: 'emberfrost' },
      { kind: 'setRules', rules: { rounds: 8, armyPoints: 300, draftStyle: 'Copies' } },
      { kind: 'setArmiesShown', shown: true },
      { kind: 'startTurnDraft' },
      { kind: 'kick', seat: 1 },
      { kind: 'newLink' },
      { kind: 'startMatch' },
    ];
    const before = s.registry.find(room(host).code)!.lobby;
    for (const a of hostOnly) expect(await refused(ben!, a)).toBe(NOT_HOST);
    expect(s.registry.find(room(host).code)!.lobby).toBe(before);

    // The host may; the host's own seat is the one setKind refuses.
    await act(host, { kind: 'setKind', seat: 2, seatKind: 'Computer' });
    await act(host, { kind: 'setTeam', seat: 1, team: 3 });
    await act(host, { kind: 'setMap', mapId: 'emberfrost' });
    await act(host, { kind: 'setRules', rules: { rounds: 8, armyPoints: 300, draftStyle: 'Copies' } });
    const l = room(ben!).lobby.lobby;
    expect(l.seats[2]).toMatchObject({ kind: 'Computer', name: 'Computer' });
    expect(l.seats[1]?.team).toBe(3);
    expect(l.mapId).toBe('emberfrost');
    expect(l.rules).toEqual({ rounds: 8, armyPoints: 300, draftStyle: 'Copies' });
    expect(await refused(host, { kind: 'setKind', seat: 0, seatKind: 'Closed' })).toBe("That's the host's seat.");
    expect(await refused(host, { kind: 'setMap', mapId: 'nowhere' })).toBe('No map has that id.');

    // Any seated player may move to an open seat.
    await act(host, { kind: 'setKind', seat: 4, seatKind: 'Open' });
    await act(ben!, { kind: 'takeSeat', seat: 4 });
    expect(room(ben!).yourSeat).toBe(4);
    expect(await refused(ben!, { kind: 'takeSeat', seat: 0 })).toBe('That seat is taken.');
  });

  it('players set their own army and ready, and the view hides other armies unless shown', async () => {
    const s = await start();
    const { host, guests: [ben] } = await lobbyOf(s, 'Ben');
    expect(await refused(ben!, { kind: 'setReady', ready: true })).toBe('Draft an army first.');
    await act(host, { kind: 'setArmy', cardIds: ARMY });
    await act(ben!, { kind: 'setArmy', cardIds: ARMY });
    await act(ben!, { kind: 'setReady', ready: true });

    expect(room(host).lobby.lobby.seats[0]?.army).toEqual(ARMY);
    expect(room(host).lobby.lobby.seats[1]).toMatchObject({ army: [], ready: true }); // Ben's army is hidden from Ana
    expect(room(ben!).lobby.lobby.seats[0]?.army).toEqual([]);
    expect(room(ben!).lobby.lobby.seats[1]?.army).toEqual(ARMY);

    await act(host, { kind: 'setArmiesShown', shown: true });
    expect(room(host).lobby.lobby.seats[1]?.army).toEqual(ARMY);
    expect(room(ben!).lobby.lobby.seats[0]?.army).toEqual(ARMY);
    // Showing armies clears the ready marks.
    expect(room(ben!).lobby.lobby.seats[1]?.ready).toBe(false);
    expect(await refused(ben!, { kind: 'setArmy', cardIds: ['no_such_card'] })).toMatch(/\S/);
  });

  it('kick opens the seat, says why and blocks that browser', async () => {
    // Kick_OpensTheSeatAndEndsTheirConnection
    const s = await start();
    const { host, guests: [ben, cy], code } = await lobbyOf(s, 'Ben', 'Cy');
    await act(host, { kind: 'kick', seat: 1 });
    expect((await ben!.next('goodbye')).reason).toBe('The host removed you from the lobby.');
    await ben!.closed;
    await settle();
    expect(room(host).lobby.lobby.seats[1]).toMatchObject({ kind: 'Open', name: null, peer: null });
    expect(room(cy!).lobby.lobby.seats[1]).toMatchObject({ kind: 'Open' });
    expect(room(host).lobby.lobby.seats[2]).toMatchObject({ kind: 'Human', name: 'Cy' });

    // The same browser (token) can't come back, even under another name or a new connection.
    const again = await s.connect('Ben2', ben!.token);
    again.send({ kind: 'joinRoom', code });
    expect((await again.next('lobbyRefused')).reason).toBe("You can't join this room.");
    // Another browser takes the seat.
    const dee = await s.connect('Dee');
    dee.send({ kind: 'joinRoom', code });
    expect((await dee.next('room')).room.yourSeat).toBe(1);
    // The block follows the token, not the seat: it holds across new links too.
    await act(host, { kind: 'newLink' });
    const code2 = room(host).code;
    const third = await s.connect('Ben3', ben!.token);
    third.send({ kind: 'joinRoom', code: code2 });
    expect((await third.next('lobbyRefused')).reason).toBe("You can't join this room.");
    // The token never reaches anyone.
    for (const c of [host, cy!, dee, again, third]) expect(JSON.stringify(c.all())).not.toContain(ben!.token);
  });

  it("kick: only another player's seat, not during a match, cancels a turn draft", async () => {
    // Kick_OnlyAnotherPlayersSeat, Kick_DuringMatch_IsRefused, Kick_DuringTurnDraft_CancelsIt
    const s = await start();
    const { host, guests: [ben], code } = await lobbyOf(s, 'Ben');
    expect(await refused(host, { kind: 'kick', seat: 0 })).toBe("That's the host's seat.");
    expect(await refused(host, { kind: 'kick', seat: 2 })).toBe('Only a player can be removed.'); // open
    await act(host, { kind: 'setKind', seat: 2, seatKind: 'Computer' });
    expect(await refused(host, { kind: 'kick', seat: 2 })).toBe('Only a player can be removed.'); // computer
    expect(await refused(host, { kind: 'kick', seat: 9 })).toBe('No such seat.');
    expect(await refused(host, { kind: 'kick', seat: 1.5 as number })).toBe(NOT_UNDERSTOOD);

    // During a match it is refused (the room says it is in one).
    const r = s.registry.find(code)!;
    const inMatch = vi.spyOn(r, 'inMatch', 'get').mockReturnValue(true);
    expect(await refused(host, { kind: 'kick', seat: 1 })).toBe('Not during a match.');
    expect(room(host).lobby.lobby.seats[1]?.kind).toBe('Human');
    inMatch.mockRestore();

    // During a turn draft it cancels the draft.
    for (let i = 3; i < 8; i++) await act(host, { kind: 'setKind', seat: i, seatKind: 'Closed' });
    await act(host, { kind: 'setRules', rules: { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' } });
    await act(host, { kind: 'startTurnDraft' });
    expect(room(host).lobby.lobby.turnDraft).not.toBeNull();
    expect(room(ben!).lobby.lobby.turnDraft?.seed).toBe(0n);
    await act(host, { kind: 'kick', seat: 1 });
    expect(room(host).lobby.lobby.turnDraft).toBeNull();
    expect(room(host).lobby.lobby.seats[1]).toMatchObject({ kind: 'Open' });
  });

  it('new link: the old code stops admitting, members keep playing', async () => {
    const s = await start();
    const { host, guests: [ben], code } = await lobbyOf(s, 'Ben');
    await act(host, { kind: 'setKind', seat: 2, seatKind: 'Open' });
    await act(host, { kind: 'setArmy', cardIds: ARMY });
    await act(host, { kind: 'newLink' });
    const fresh = room(host).code;
    expect(fresh).not.toBe(code);
    expect(room(ben!).code).toBe(fresh);
    expect(s.registry.find(code)).toBeUndefined();
    expect(s.registry.find(fresh)?.members).toHaveLength(2);

    const cy = await s.connect('Cy');
    cy.send({ kind: 'joinRoom', code });
    expect((await cy.next('lobbyRefused')).reason).toBe('No room has that code.');
    cy.send({ kind: 'joinRoom', code: fresh });
    expect((await cy.next('room')).room.yourSeat).toBe(2);

    // The room goes on: the lobby kept its state and members can still act.
    expect(room(ben!).lobby.lobby.seats[0]?.army).toEqual([]); // Ana's army is hidden from Ben, as before
    await act(ben!, { kind: 'setArmy', cardIds: ARMY });
    expect(room(ben!).lobby.lobby.seats[1]?.army).toEqual(ARMY);
    // Leaving still tears the room down under its new code.
    for (const c of [host, ben!, cy]) c.send({ kind: 'leaveRoom' });
    await settle();
    expect(s.registry.size).toBe(0);
  });

  it('when the host leaves the next seated human becomes host', async () => {
    const s = await start();
    const { host, guests: [ben, cy], code } = await lobbyOf(s, 'Ben', 'Cy');
    expect(room(ben!).hostSeat).toBe(0);
    host.send({ kind: 'leaveRoom' });
    await settle();
    expect(room(ben!).hostSeat).toBe(1);
    expect(room(cy!).hostSeat).toBe(1);
    expect(s.registry.find(code)!.hostSeat).toBe(1);

    // The new host has the powers; the old host's seat is just an open seat now.
    expect(await refused(cy!, { kind: 'setMap', mapId: 'emberfrost' })).toBe(NOT_HOST);
    await act(ben!, { kind: 'setMap', mapId: 'emberfrost' });
    expect(room(cy!).lobby.lobby.mapId).toBe('emberfrost');
    expect(await refused(ben!, { kind: 'setKind', seat: 1, seatKind: 'Closed' })).toBe("That's the host's seat.");
    await act(ben!, { kind: 'setKind', seat: 0, seatKind: 'Closed' });

    // A newcomer who lands in seat 0 does not take the host over.
    await act(ben!, { kind: 'setKind', seat: 0, seatKind: 'Open' });
    const dee = await s.connect('Dee');
    dee.send({ kind: 'joinRoom', code });
    expect((await dee.next('room')).room.yourSeat).toBe(0);
    await settle();
    expect(room(ben!).hostSeat).toBe(1);
    expect(await refused(dee, { kind: 'newLink' })).toBe(NOT_HOST);

    // When the host drops, the lowest seat held by a connected human takes over (Dee, seat 0).
    ben!.ws.terminate();
    await ben!.closed;
    await settle();
    expect(room(dee).hostSeat).toBe(0);
    expect(room(cy!).hostSeat).toBe(0);
    await act(dee, { kind: 'setMap', mapId: 'ridge' });
    expect(room(cy!).lobby.lobby.mapId).toBe('ridge');
  });

  it('hostile lobby messages are refused without changing the lobby', async () => {
    const s = await start();
    const { host, guests: [ben], code } = await lobbyOf(s, 'Ben');
    const r = s.registry.find(code)!;
    const before = r.lobby;
    const bad: unknown[] = [
      undefined, null, 5, 'takeSeat', [], {}, { kind: 5 }, { kind: 'nonsense' },
      { kind: 'takeSeat' }, { kind: 'takeSeat', seat: '3' }, { kind: 'takeSeat', seat: -1 },
      { kind: 'setKind', seat: 2, seatKind: 'Human' }, { kind: 'setKind', seat: 2, seatKind: 'Wizard' },
      { kind: 'setTeam', seat: 2, team: 'a' }, { kind: 'setMap', mapId: 7 }, { kind: 'setRules', rules: null },
      { kind: 'setRules', rules: { rounds: 'x', armyPoints: 300, draftStyle: 'Copies' } },
      { kind: 'setRules', rules: { rounds: 8, armyPoints: 300 } },
      { kind: 'setArmiesShown', shown: 'yes' }, { kind: 'setArmy', cardIds: 'warden' }, { kind: 'setArmy', cardIds: [1, 2] },
      { kind: 'setReady', ready: 1 }, { kind: 'kick', seat: null },
    ];
    for (const a of bad) {
      host.send({ kind: 'lobby', action: a });
      expect((await host.next('lobbyRefused')).reason).toBe(NOT_UNDERSTOOD);
    }
    host.send({ kind: 'lobby' });
    expect((await host.next('lobbyRefused')).reason).toBe(NOT_UNDERSTOOD);
    expect(r.lobby).toBe(before);
    expect(host.isOpen() && ben!.isOpen()).toBe(true);
  });

  it('a fractional team, round count or army points are not understood', async () => {
    const s = await start();
    const { host, code } = await lobbyOf(s, 'Ben');
    const r = s.registry.find(code)!;
    const before = r.lobby;
    for (const a of [
      { kind: 'setTeam', seat: 1, team: 1.5 },
      { kind: 'setRules', rules: { rounds: 8.5, armyPoints: 300, draftStyle: 'Copies' } },
      { kind: 'setRules', rules: { rounds: 8, armyPoints: 300.5, draftStyle: 'Copies' } },
    ]) {
      host.send({ kind: 'lobby', action: a });
      expect((await host.next('lobbyRefused')).reason).toBe(NOT_UNDERSTOOD);
    }
    expect(r.lobby).toBe(before);
  });

  it('an unexpected internal error says goodbye and leaves the server running', async () => {
    const s = await start();
    const { host, guests: [ben], code } = await lobbyOf(s, 'Ben');
    const r = s.registry.find(code)!;
    vi.spyOn(r, 'act').mockImplementation(() => {
      throw new Error('boom');
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    ben!.send({ kind: 'lobby', action: { kind: 'setReady', ready: true } });
    expect((await ben!.next('goodbye')).reason).toBe('Something went wrong on the server.');
    await ben!.closed;
    expect(JSON.stringify(log.mock.calls)).not.toContain(ben!.token);
    // The server and the room carry on.
    await settle();
    expect(host.isOpen()).toBe(true);
    expect(room(host).lobby.lobby.seats[1]).toMatchObject({ kind: 'Open' });
    const dee = await s.connect('Dee');
    dee.send({ kind: 'joinRoom', code });
    expect((await dee.next('room')).room.yourSeat).toBe(1);
  });

  it('room.apply is the one way in: a change always broadcasts', async () => {
    const s = await start();
    const { host, code } = await lobbyOf(s);
    const r = s.registry.find(code)!;
    const n = host.all().filter((m) => m.kind === 'room').length;
    expect(r.apply((l) => lobby.setKind(l, 3, 'Closed', 0))).toBeNull();
    expect(r.apply((l) => lobby.setKind(l, 0, 'Closed', 0))).toBe("That's the host's seat.");
    await settle();
    expect(host.all().filter((m) => m.kind === 'room')).toHaveLength(n + 1);
    expect(loadGameData().cards.size).toBeGreaterThan(0);
  });
});
