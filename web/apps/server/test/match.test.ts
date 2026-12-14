// The server-held match over real WebSockets: views, commands, refusals, computer seats and their pace, game ids,
// rematch and back to the lobby. Several cases are twins of tests/Tactics.Net.Tests/SessionTests.cs (named below).
import { GreedyAgent } from '@shackle/ai';
import type { MatchSeat, OnlineServerMessage } from '@shackle/protocol';
import { DEFAULT_MATCH_RULES, type GameEvent, type GameState, HIDDEN, type MatchRules, teamOf } from '@shackle/rules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findMap, loadGameData } from '../src/data';
import { AI_MIN_THINK_MS, CATCH_UP_MAX_MS, MatchHost, type MatchViewer, type Timers } from '../src/matchHost';
import { ServerAi } from '../src/serverAi';
import {
  ARMY, type Of, type TestClient, type TestServer, type TestServerOptions, last, matches, of, orders, playToEnd, room, settle,
  startMatch, startTestServer, table,
} from './helpers';

let server: TestServer | null = null;
const start = async (opts: TestServerOptions = {}): Promise<TestServer> => (server = await startTestServer(opts));
afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = null;
});

const NOT_STARTED = "The match hasn't started.";
const NOT_YOUR_SEAT = "That isn't your seat.";
const NOT_HOST = 'Only the host can do that.';

/** No secret of another team is in this view: unrevealed orders and Feints of other teams are blank, coffers unknown. */
function expectOwnView(v: GameState, seat: number): void {
  for (const [p, list] of v.orders) {
    if (teamOf(v, p) === teamOf(v, seat)) continue;
    const revealed = v.revealedCount.get(p) ?? 0;
    list.forEach((id, k) => { if (k >= revealed) expect(id).toBe(HIDDEN); });
  }
  for (const p of v.feints.keys()) expect(teamOf(v, p)).toBe(teamOf(v, seat));
  for (const face of v.coffers.values()) expect(face).toBe('Unknown');
}

describe('the server-held match', () => {
  it('a two-human match plays to Game over with every member seeing only its own view', async () => {
    const s = await start({ minThinkMs: 0 });
    const t = await table(s, { guests: 1, computers: 0, rules: { rounds: 6, armyPoints: 200, draftStyle: 'Copies' } });
    const played = playToEnd(t.humans);
    const starts = await startMatch(t);
    expect(starts.map((m) => m.yourSeat)).toEqual([0, 1]);
    await played;

    const gameId = starts[0]!.gameId;
    for (const [i, c] of t.humans.entries()) {
      const ms = matches(c, gameId);
      expect(ms[0]!.events).toEqual([]);
      expect(last(ms).view.phase).toBe('GameOver');
      for (const m of ms) {
        expect(m.seat).toBe(i);
        expectOwnView(m.view, i);
      }
    }
    // Both saw the same events, message for message, and the room stays in the match until the host decides.
    const events = (c: TestClient): readonly GameEvent[][] => matches(c, gameId).map((m) => [...m.events]);
    expect(events(t.guests[0]!)).toEqual(events(t.host));
    expect(s.registry.find(t.code)!.inMatch).toBe(true);
    expect(room(t.host)).toMatchObject({ inMatch: true, gameId });
  }, 60_000);

  it('a whole match with computer seats and humans who auto-ack runs to a winner', async () => {
    const s = await start({ minThinkMs: 0 });
    const t = await table(s, { guests: 1, computers: 2, rules: { rounds: 6, armyPoints: 200, draftStyle: 'Copies' } });
    const played = playToEnd(t.humans);
    const starts = await startMatch(t);
    await played;
    const gameId = starts[0]!.gameId;
    expect(starts[0]!.seats.map((x) => x.computer)).toEqual([false, false, true, true]);
    const final = last(matches(t.host, gameId)).view;
    expect(final.phase).toBe('GameOver');
    const events = (c: TestClient): readonly GameEvent[][] => matches(c, gameId).map((m) => [...m.events]);
    expect(events(t.guests[0]!)).toEqual(events(t.host));
    // Computer seats acted (their orders went in) and nobody was refused or told of an error.
    expect(events(t.host).flat().some((e) => e.type === 'OrdersCommitted' && e.player >= 2)).toBe(true);
    for (const c of t.humans) {
      expect(of(c, 'error')).toEqual([]);
      for (const m of matches(c, gameId)) expectOwnView(m.view, m.seat);
    }
  }, 60_000);

  it('a computer seat plays and waits for every connected human\'s playbackDone', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 1 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await Promise.all(t.humans.map((h) => h.next('match')));
    const thinking = (): Of<'thinking'>[] => of(t.host, 'thinking').filter((m) => m.gameId === gameId);

    s.clock.advance(5_000);
    t.host.send({ kind: 'playbackDone', gameId });
    await settle();
    s.clock.advance(5_000);
    await settle();
    expect(thinking()).toEqual([]); // Ben hasn't caught up
    expect(matches(t.host, gameId)).toHaveLength(1);

    t.guests[0]!.send({ kind: 'playbackDone', gameId });
    await settle();
    expect(thinking()).toEqual([{ kind: 'thinking', gameId, seat: 2 }]);
    s.clock.advance(AI_MIN_THINK_MS - 1);
    await settle();
    expect(matches(t.host, gameId)).toHaveLength(1); // at least AI_MIN_THINK_MS after the last ack
    s.clock.advance(1);
    await settle();
    for (const h of t.humans) {
      expect(matches(h, gameId)).toHaveLength(2);
      expect(last(matches(h, gameId)).view.orders.has(2)).toBe(true);
    }
    expect(last(thinking()).seat).toBeNull();

    // Nobody acks the next game: the computer waits at most CATCH_UP_MAX_MS.
    t.host.send({ kind: 'rematch' });
    const [again] = await Promise.all(t.humans.map((h) => h.next('matchStart')));
    const next = again!.gameId;
    await settle();
    s.clock.advance(CATCH_UP_MAX_MS - 1);
    await settle();
    expect(matches(t.host, next)).toHaveLength(1);
    s.clock.advance(1);
    await settle();
    expect(matches(t.host, next)).toHaveLength(2);
    expect(last(matches(t.guests[0]!, next)).view.orders.has(2)).toBe(true);
  });

  it('a computer seat that fails stops the match with an error to everyone', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 1 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    vi.spyOn(GreedyAgent.prototype, 'decide').mockImplementation(() => { throw new Error('the agent broke'); });
    for (const h of t.humans) h.send({ kind: 'playbackDone', gameId });
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    for (const h of t.humans) expect(await h.next('error')).toEqual({ kind: 'error', gameId, message: 'the agent broke' });
    expect(of(t.host, 'refused')).toEqual([]);

    // An illegal computer command is an error too, not a refusal.
    vi.spyOn(GreedyAgent.prototype, 'decide').mockImplementation(() => orders(2, ['nobody', 'nobody', 'nobody']));
    t.host.send({ kind: 'rematch' });
    const [again] = await Promise.all(t.humans.map((h) => h.next('matchStart')));
    await settle();
    for (const h of t.humans) h.send({ kind: 'playbackDone', gameId: again!.gameId });
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    for (const h of t.humans) expect((await h.next('error')).message).toMatch(/^Computer seat 2 sent an illegal command: /);
    s.clock.advance(CATCH_UP_MAX_MS);
    await settle();
    expect(of(t.host, 'error')).toHaveLength(2); // it stops asking
  });

  it('simultaneous orders from two seats are both applied', async () => {
    // SimultaneousOrders_AllAgree
    const s = await start();
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    t.host.send({ kind: 'command', gameId, command: orders(0) });
    t.guests[0]!.send({ kind: 'command', gameId, command: orders(1) });
    await settle();
    const state = s.registry.find(t.code)!.match!.state;
    expect(state.orders.has(0)).toBe(true);
    expect(state.orders.has(1)).toBe(true);
    expect(state.phase).toBe('Turns');
    const events = (c: TestClient): readonly GameEvent[][] => matches(c, gameId).map((m) => [...m.events]);
    expect(events(t.guests[0]!)).toEqual(events(t.host));
    expect(matches(t.host, gameId)).toHaveLength(3);
    expect(of(t.host, 'refused')).toEqual([]);
  });

  it('a stale command is refused only to its sender', async () => {
    // IllegalCommand_RejectedOnlyToProposer
    const s = await start();
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    t.host.send({ kind: 'command', gameId, command: orders(0) });
    await settle();
    const before = s.registry.find(t.code)!.match!.state;
    // Ana sends orders again from her old view: the rules refuse, she alone is told, and nothing changes.
    t.host.send({ kind: 'command', gameId, command: orders(0, ['chainspeaker_orra', 'chainspeaker_orra', 'chainspeaker_orra']) });
    const r = await t.host.next('refused');
    expect(r.gameId).toBe(gameId);
    expect(r.error).toMatch(/\S/);
    await settle();
    expect(of(t.guests[0]!, 'refused')).toEqual([]);
    expect(s.registry.find(t.code)!.match!.state).toBe(before);
    expect(matches(t.guests[0]!, gameId)).toHaveLength(2);
    // A command that isn't a command at all isn't understood, and never reaches the rules.
    t.guests[0]!.send({ kind: 'command', gameId, command: { type: 'Teleport', player: 1 } });
    expect((await t.guests[0]!.next('lobbyRefused')).reason).toBe("That message wasn't understood.");
    expect(s.registry.find(t.code)!.match!.state).toBe(before);
  });

  it('a command for another seat is refused', async () => {
    // ProposalForAnotherSeat_IsRefused
    const s = await start();
    const t = await table(s, { guests: 1, computers: 1 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    t.guests[0]!.send({ kind: 'command', gameId, command: orders(0) });
    expect(await t.guests[0]!.next('refused')).toEqual({ kind: 'refused', gameId, error: NOT_YOUR_SEAT });
    t.guests[0]!.send({ kind: 'command', gameId, command: orders(2) }); // the computer's seat
    expect((await t.guests[0]!.next('refused')).error).toBe(NOT_YOUR_SEAT);
    await settle();
    expect(s.registry.find(t.code)!.match!.state.orders.has(0)).toBe(false);
    expect(of(t.host, 'refused')).toEqual([]);
  });

  it('a command before the match starts is refused', async () => {
    // ProposalBeforeStart_IsRefused
    const s = await start();
    const t = await table(s, { guests: 1, computers: 0 });
    t.guests[0]!.send({ kind: 'command', gameId: 1, command: orders(1) });
    expect(await t.guests[0]!.next('refused')).toEqual({ kind: 'refused', gameId: 1, error: NOT_STARTED });
    t.guests[0]!.send({ kind: 'playbackDone', gameId: 1 }); // harmless
    t.guests[0]!.send({ kind: 'command', gameId: 'x', command: orders(1) });
    expect((await t.guests[0]!.next('lobbyRefused')).reason).toBe("That message wasn't understood.");
    await settle();
    expect(s.registry.find(t.code)!.inMatch).toBe(false);
  });

  it('match seats are numbered without closed gaps', async () => {
    // Seats_AreNumberedWithoutClosedGaps
    const s = await start();
    const host = await s.connect('Ana');
    host.send({ kind: 'createRoom', mapId: 'ridge' });
    const code = (await host.next('room')).room.code;
    for (let i = 1; i < 8; i++)
      host.send({ kind: 'lobby', action: { kind: 'setKind', seat: i, seatKind: i === 2 ? 'Open' : i === 4 ? 'Computer' : 'Closed' } });
    await settle();
    const ben = await s.connect('Ben');
    ben.send({ kind: 'joinRoom', code });
    expect((await ben.next('room')).room.yourSeat).toBe(2);
    for (const h of [host, ben]) {
      h.send({ kind: 'lobby', action: { kind: 'setArmy', cardIds: ARMY } });
      h.send({ kind: 'lobby', action: { kind: 'setReady', ready: true } });
    }
    await settle();
    host.send({ kind: 'lobby', action: { kind: 'startMatch' } });
    const [a, b] = await Promise.all([host.next('matchStart'), ben.next('matchStart')]);
    const seats: MatchSeat[] = [
      { seat: 0, name: 'Ana', team: 0, computer: false },
      { seat: 1, name: 'Ben', team: 2, computer: false },
      { seat: 2, name: 'Computer', team: 4, computer: true },
    ];
    expect(a).toEqual({ kind: 'matchStart', gameId: a!.gameId, mapId: 'ridge', seats, yourSeat: 0 });
    expect(b).toEqual({ kind: 'matchStart', gameId: a!.gameId, mapId: 'ridge', seats, yourSeat: 1 });
    const state = s.registry.find(code)!.match!.state;
    expect(state.players).toEqual([
      { id: 0, team: 0, armyId: 'seat-0', startZone: 0 },
      { id: 1, team: 2, armyId: 'seat-1', startZone: 1 },
      { id: 2, team: 4, armyId: 'seat-2', startZone: 2 },
    ]);
    expect((await ben.next('match')).seat).toBe(1);
    // The computer seat drafted its own army at the start.
    expect(s.registry.find(code)!.lobby.seats[4]!.army.length).toBeGreaterThan(0);
    expect(room(host).lobby.lobby.seats[4]!.army).toEqual([]); // hidden: armies aren't shown
  });

  it('messages for an old game id are ignored after a rematch', async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 1 });
    const [first] = await startMatch(t);
    const old = first!.gameId;
    await settle();
    // The computer is about to decide in the old game when the host asks for a rematch: its decision is dropped.
    for (const h of t.humans) h.send({ kind: 'playbackDone', gameId: old });
    await settle();
    expect(last(of(t.host, 'thinking'))).toEqual({ kind: 'thinking', gameId: old, seat: 2 });
    t.host.send({ kind: 'rematch' });
    const [again] = await Promise.all(t.humans.map((h) => h.next('matchStart')));
    const now = again!.gameId;
    expect(now).not.toBe(old);
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    await settle();
    expect(matches(t.host, old)).toHaveLength(1);

    // A command and acks for the old game change nothing: no refusal, no new view, and the computer still waits.
    const state = s.registry.find(t.code)!.match!.state;
    t.host.send({ kind: 'command', gameId: old, command: orders(0) });
    for (const h of t.humans) h.send({ kind: 'playbackDone', gameId: old });
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    await settle();
    expect(s.registry.find(t.code)!.match!.state).toBe(state);
    expect(of(t.host, 'refused')).toEqual([]);
    expect(matches(t.host, now)).toHaveLength(1);
    expect(of(t.host, 'thinking').filter((m) => m.gameId === now)).toEqual([]);

    for (const h of t.humans) h.send({ kind: 'playbackDone', gameId: now });
    await settle();
    s.clock.advance(AI_MIN_THINK_MS);
    await settle();
    expect(matches(t.host, now)).toHaveLength(2);
  });

  it('rematch keeps seats and rules; back to lobby returns everyone', async () => {
    // Rematch_StartsAgainWithTheSameSeats, Rematch_KeepsRules, BackToLobby_ClientsReturnToTheLobby
    const rules: MatchRules = { rounds: 8, armyPoints: 300, draftStyle: 'OnePerArmy' };
    const s = await start();
    const t = await table(s, { guests: 2, computers: 1, rules });
    const [ben, cy] = t.guests as [TestClient, TestClient];
    const starts = await startMatch(t);
    const gameId = starts[0]!.gameId;
    await settle();
    t.host.send({ kind: 'command', gameId, command: orders(0) });
    await settle();
    const r = s.registry.find(t.code)!;
    expect(r.match!.state.orders.has(0)).toBe(true);
    const armies = [...r.match!.state.figures.values()].map((f) => f.unitId);

    // Only the host, and only in a match.
    ben.send({ kind: 'rematch' });
    expect((await ben.next('lobbyRefused')).reason).toBe(NOT_HOST);
    ben.send({ kind: 'backToLobby' });
    expect((await ben.next('lobbyRefused')).reason).toBe(NOT_HOST);
    // Lobby changes wait for the lobby.
    t.host.send({ kind: 'lobby', action: { kind: 'setTeam', seat: 1, team: 5 } });
    expect((await t.host.next('lobbyRefused')).reason).toBe('Not during a match.');

    t.host.send({ kind: 'rematch' });
    const again = await Promise.all(t.humans.map((h) => h.next('matchStart')));
    expect(again[0]!.gameId).not.toBe(gameId);
    expect(again.map((m) => m.seats)).toEqual(starts.map((m) => m.seats));
    expect(again.map((m) => m.yourSeat)).toEqual([0, 1, 2]);
    await settle();
    for (const h of t.humans) {
      const v = last(matches(h, again[0]!.gameId)).view;
      expect(v.round).toBe(1);
      expect(v.rules).toEqual(rules);
      expect(v.orders.size).toBe(0);
    }
    expect([...r.match!.state.figures.values()].map((f) => f.unitId)).toEqual(armies);

    // Cy drops out mid-match: the computer plays her seat, and back in the lobby it is open again.
    cy.close();
    await settle();
    expect(room(t.host).away).toEqual([2]);
    t.host.send({ kind: 'backToLobby' });
    for (const h of [t.host, ben]) {
      await settle();
      const info = room(h);
      expect(info).toMatchObject({ inMatch: false, gameId: null, away: [] });
      expect(info.lobby.lobby.seats.map((x) => x.ready)).toEqual(Array(8).fill(false));
      expect(info.lobby.lobby.seats[2]).toMatchObject({ kind: 'Open', name: null, away: false });
      expect(info.lobby.lobby.seats[1]).toMatchObject({ kind: 'Human', name: 'Ben' });
      expect(info.lobby.lobby.rules).toEqual(rules);
    }
    expect(r.inMatch).toBe(false);
    t.host.send({ kind: 'rematch' });
    expect((await t.host.next('lobbyRefused')).reason).toBe(NOT_STARTED);
  });

  // ---------- carry-forwards from the Task 5 review ----------

  it("a failing computer seat says thinking null before the error", async () => {
    const s = await start({ manualTimers: true });
    const t = await table(s, { guests: 1, computers: 1 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    vi.spyOn(GreedyAgent.prototype, 'decide').mockImplementation(() => { throw new Error('the agent broke'); });
    for (const h of t.humans) h.send({ kind: 'playbackDone', gameId });
    await settle();
    expect(last(of(t.host, 'thinking'))).toEqual({ kind: 'thinking', gameId, seat: 2 });
    s.clock.advance(AI_MIN_THINK_MS);
    await settle();
    for (const h of t.humans) {
      const tail = h.all().filter((m) => (m.kind === 'thinking' || m.kind === 'error') && m.gameId === gameId).slice(-2);
      expect(tail).toEqual([{ kind: 'thinking', gameId, seat: null }, { kind: 'error', gameId, message: 'the agent broke' }]);
    }
  });

  it('after back to lobby, a command or ack for the match just ended is ignored', async () => {
    const s = await start();
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    t.host.send({ kind: 'backToLobby' });
    await settle();
    t.guests[0]!.send({ kind: 'command', gameId, command: orders(1) });
    t.guests[0]!.send({ kind: 'playbackDone', gameId });
    await settle();
    expect(of(t.guests[0]!, 'refused')).toEqual([]);
    expect(of(t.guests[0]!, 'lobbyRefused')).toEqual([]);
    // Any other game id still hears that no match is running.
    t.guests[0]!.send({ kind: 'command', gameId: gameId + 1000, command: orders(1) });
    expect(await t.guests[0]!.next('refused')).toEqual({ kind: 'refused', gameId: gameId + 1000, error: NOT_STARTED });
  });

  it('a spectator who never acks does not hold up a computer step', () => {
    const data = loadGameData();
    let now = 0;
    const due: { at: number; fn: () => void }[] = [];
    const timers: Timers = {
      now: () => now,
      after: (ms, fn) => {
        const e = { at: now + ms, fn };
        due.push(e);
        return () => {
          const i = due.indexOf(e);
          if (i >= 0) due.splice(i, 1);
        };
      },
    };
    const advance = (ms: number): void => {
      const target = now + ms;
      for (;;) {
        const e = due.filter((x) => x.at <= target).sort((a, b) => a.at - b.at)[0];
        if (e === undefined) break;
        due.splice(due.indexOf(e), 1);
        now = e.at;
        e.fn();
      }
      now = target;
    };
    const sent = { player: [] as OnlineServerMessage[], spectator: [] as OnlineServerMessage[] };
    const viewers: MatchViewer[] = [
      { id: 1, seat: 0, send: (m) => sent.player.push(m) },
      { id: 2, seat: null, send: (m) => sent.spectator.push(m) },
    ];
    const armies = new Map([0, 1].map((p) => [`seat-${p}`, { id: `seat-${p}`, name: `P${p}`, cardIds: ARMY }]));
    const host = new MatchHost({
      gameId: 999_001,
      seed: 7n,
      board: findMap('ridge')!.board,
      cards: data.cards,
      slots: [0, 1].map((p) => ({ id: p, team: p, armyId: `seat-${p}`, startZone: p })),
      armies,
      rules: DEFAULT_MATCH_RULES,
      computerSeats: () => new Set([1]),
      viewers: () => viewers,
      ai: new ServerAi(),
      env: { timers, pacing: { minThinkMs: AI_MIN_THINK_MS, catchUpMaxMs: CATCH_UP_MAX_MS, draftPickMs: 0 } },
    });
    host.start();
    host.playbackDone(1, 999_001); // only the seated player acks
    advance(AI_MIN_THINK_MS);
    expect(host.state.orders.has(1)).toBe(true);
    expect(sent.spectator.filter((m) => m.kind === 'match')).toHaveLength(2);
    host.close();
  });

  it('malformed commands are refused before the rules and change nothing', async () => {
    const s = await start();
    const t = await table(s, { guests: 1, computers: 0 });
    const [first] = await startMatch(t);
    const gameId = first!.gameId;
    await settle();
    const before = s.registry.find(t.code)!.match!.state;
    const good = orders(0) as unknown as Record<string, unknown>;
    const bad: unknown[] = [
      { ...good, unitIds: '0:warden_halveth' },
      { ...good, unitIds: ['0:warden_halveth', 3, '0:chainspeaker_orra'] },
      { ...good, feint: 5 },
      { ...good, extra: true },
      { type: 'MoveFigure', player: 0, figureId: 1, destination: 'here', useLeap: false, carried: null, facing: null },
      { type: 'MoveFigure', player: 0, figureId: 1, destination: { q: 0, r: 0, s: 0 }, useLeap: false, carried: null, facing: null },
      { type: 'MoveFigure', player: 0, figureId: 1, destination: { q: 0, r: 0 }, useLeap: 1, carried: null, facing: null },
      { type: 'AttackFigure', player: 0, attackerId: '1', targetId: 2 },
      { type: 'TurnFigure', player: 0, figureId: 1, facing: 0.5 },
      { type: 'EndActivation', player: 0, figureId: 1 },
      { type: 'Teleport', player: 0 },
      [orders(0)],
    ];
    for (const command of bad) {
      t.host.send({ kind: 'command', gameId, command });
      expect((await t.host.next('lobbyRefused')).reason).toBe("That message wasn't understood.");
    }
    await settle();
    expect(s.registry.find(t.code)!.match!.state).toBe(before);
    expect(of(t.host, 'refused')).toEqual([]);
    expect(matches(t.guests[0]!, gameId)).toHaveLength(1);
  });

  it('matchCodes lists the rooms in a match, and not a room still in its lobby', async () => {
    const s = await start();
    const inLobby = await table(s, { guests: 0, computers: 1 });
    const playing = await table(s, { guests: 0, computers: 1 });
    expect(s.registry.matchCodes()).toEqual([]);
    await startMatch(playing);
    expect(s.registry.matchCodes()).toEqual([playing.code]);
    expect(s.registry.matchCodes()).not.toContain(inLobby.code);
  });
});
