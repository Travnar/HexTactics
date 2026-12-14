// Ported from tests/Tactics.Net.Tests/LobbyTests.cs (the wire round-trips go through @shackle/protocol's codec).
import {
  type MatchRules,
  ARMY_POINT_BUDGET,
  boardToJson,
  draftDone,
  draftOptions,
  draftTurn,
  loadBoard,
  picksOf,
  validateDraft,
  validateMatchRules,
} from '@shackle/rules';
import { type OnlineClientMessage, decode, encode } from '@shackle/protocol';
import { describe, expect, it } from 'vitest';
import { readData } from '../../rules/test/helpers/testData';
import { cards as loadCards } from '../../rules/test/helpers/testGames';
import * as lobby from '../src/index';
import { type Lobby, type LobbyResult, type LobbyView, type SeatKind } from '../src/index';

const cards = loadCards();
const ridgeJson = readData('maps', 'ridge.json');

/** A board of two start zones of 12 hexes, for the start-zone limit. */
function twoZoneJson(): string {
  const b = loadBoard(ridgeJson);
  return boardToJson({ name: 'Tiny', tiles: b.tiles, startZones: b.startZones.slice(0, 2) });
}

const small = ['warden_halveth', 'chainspeaker_orra'];
const big = ['warden_halveth', 'chainspeaker_orra', 'gaol_sentinels']; // 220 points

const fresh = (): Lobby => lobby.create('Travis', 'ridge', 'Chainridge', ridgeJson);

const ok = ([l, error]: LobbyResult): Lobby => {
  expect(error).toBeNull();
  return l;
};
const fails = (r: LobbyResult, error: string): void => expect(r[1]).toBe(error);
const kind = (l: Lobby, seat: number, k: SeatKind): Lobby => ok(lobby.setKind(l, seat, k));

/** A message that carries a lobby view, sent through the wire codec. */
const roundTrip = <T = { lobby: LobbyView; yourSeat: number }>(m: unknown): T => decode<T>(encode(m));

const turnRules: MatchRules = { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' };

/** Host and Mara seated, one per match. */
const turnLobby = (): Lobby => ok(lobby.setRules(ok(lobby.join(fresh(), 'Mara', 5)), turnRules));

/** Plays the draft to its end, each seat taking its first option until it has nothing left. */
function playDraft(start: Lobby): Lobby {
  let l = start;
  while (l.turnDraft !== null && !draftDone(l.turnDraft)) {
    const seat = draftTurn(l.turnDraft) as number;
    const options = draftOptions(l.turnDraft, seat);
    l = ok(options.length > 0 ? lobby.turnDraftPick(l, seat, options[0] as string, cards) : lobby.turnDraftPass(l, seat, cards));
  }
  return l;
}

describe('LobbyTests', () => {
  it('Create_HostInSeatOne_OneOpenSeat_RestClosed', () => {
    const l = fresh();
    expect(l.seats.length).toBe(8);
    expect([l.seats[0]!.kind, l.seats[0]!.name, l.seats[0]!.peer, l.seats[0]!.team]).toEqual(['Human', 'Travis', lobby.HOST_PEER, 0]);
    expect([l.seats[1]!.kind, l.seats[1]!.team]).toEqual(['Open', 1]);
    for (const s of l.seats.slice(2)) expect(s.kind).toBe('Closed');
    expect(l.armiesShown).toBe(false);
    expect(lobby.startZones(l)).toBe(4);
  });

  it('Join_FillsTheFirstOpenSeat', () => {
    let l = ok(lobby.join(kind(fresh(), 2, 'Open'), 'Mara', 5));
    expect([l.seats[1]!.kind, l.seats[1]!.name, l.seats[1]!.peer]).toEqual(['Human', 'Mara', 5]);
    l = ok(lobby.join(l, 'Sam', 6));
    expect(l.seats[2]!.name).toBe('Sam');
    expect(lobby.seatOf(l, 6)).toBe(2);
  });

  it('Join_Refusals', () => {
    const l = ok(lobby.join(fresh(), 'Mara', 5));
    fails(lobby.join(l, 'Sam', 6), 'The lobby is full.');
    fails(lobby.join(kind(l, 2, 'Open'), 'mara', 6), 'Someone in the lobby is already called mara.');
    fails(lobby.join(kind(l, 2, 'Open'), '  ', 6), 'Enter a name first.');
  });

  it('Leave_OpensTheSeat', () => {
    const l = ok(lobby.leave(ok(lobby.join(fresh(), 'Mara', 5)), 5));
    expect(l.seats[1]!.kind).toBe('Open');
    expect(l.seats[1]!.name).toBeNull();
    expect(lobby.seatOf(l, 5)).toBeNull();
  });

  it('TakeSeat_MovesToAnOpenSeat', () => {
    let l = ok(lobby.join(kind(fresh(), 3, 'Open'), 'Mara', 5));
    l = ok(lobby.takeSeat(l, 5, 3));
    expect(l.seats[1]!.kind).toBe('Open');
    expect(l.seats[3]!.name).toBe('Mara');
    fails(lobby.takeSeat(l, 5, 0), 'That seat is taken.');
  });

  it('SetKind_Rules', () => {
    const l = ok(lobby.join(fresh(), 'Mara', 5));
    fails(lobby.setKind(l, 0, 'Computer'), "That's the host's seat.");
    fails(lobby.setKind(l, 1, 'Closed'), 'Mara sits there.');
    fails(lobby.setKind(l, 2, 'Human'), 'A player takes a seat by joining.');
    const c = kind(l, 2, 'Computer');
    expect([c.seats[2]!.kind, c.seats[2]!.name]).toEqual(['Computer', 'Computer']);
  });

  it('SetTeam_RangeChecked', () => {
    const l = ok(lobby.setTeam(fresh(), 1, 0));
    expect(l.seats[1]!.team).toBe(0);
    fails(lobby.setTeam(l, 1, 8), 'Teams are 1 to 8.');
  });

  it('SetArmy_ValidatedAgainstTheSeatsZone', () => {
    const l = ok(lobby.setArmy(fresh(), 0, small, cards));
    expect([...l.seats[0]!.army]).toEqual(small);
    const over = validateDraft(cards, ['kesh_brokenchain', 'kesh_brokenchain', 'warden_halveth'], ARMY_POINT_BUDGET, 12);
    expect(over).not.toBeNull();
    fails(lobby.setArmy(l, 0, ['kesh_brokenchain', 'kesh_brokenchain', 'warden_halveth'], cards), over as string);
  });

  it('Ready_NeedsAnArmy', () => {
    fails(lobby.setReady(fresh(), 0, true, cards), 'Draft an army first.');
    const l = ok(lobby.setReady(ok(lobby.setArmy(fresh(), 0, small, cards)), 0, true, cards));
    expect(l.seats[0]!.ready).toBe(true);
  });

  it('MapChange_ArmiesSetting_AndSeatKinds_ClearReady', () => {
    const ready = ok(lobby.setReady(ok(lobby.setArmy(fresh(), 0, small, cards)), 0, true, cards));
    expect(ok(lobby.setMap(ready, 'ridge2', 'Ridge two', ridgeJson)).seats[0]!.ready).toBe(false);
    expect(ok(lobby.setArmiesShown(ready, true)).seats[0]!.ready).toBe(false);
    expect(kind(ready, 2, 'Computer').seats[0]!.ready).toBe(false);
    expect(ok(lobby.setArmy(ready, 0, ['warden_halveth'], cards)).seats[0]!.ready).toBe(false);
    expect(ok(lobby.setMap(ready, 'ridge2', 'Ridge two', ridgeJson)).mapName).toBe('Ridge two');
  });

  it('WhyNotStart_EachReasonInTurn', () => {
    let l = fresh();
    expect(lobby.whyNotStart(l)).toBe('Fill or close the open seats.');
    l = ok(lobby.join(l, 'Mara', 5));
    l = ok(lobby.setTeam(l, 1, 0));
    expect(lobby.whyNotStart(l)).toBe('At least two teams are needed.');
    l = ok(lobby.setTeam(l, 1, 1));
    expect(lobby.whyNotStart(l)).toBe("Travis isn't ready.");
    l = ok(lobby.setReady(ok(lobby.setArmy(l, 0, small, cards)), 0, true, cards));
    expect(lobby.whyNotStart(l)).toBe("Mara isn't ready.");
    l = ok(lobby.setReady(ok(lobby.setArmy(l, 1, small, cards)), 1, true, cards));
    expect(lobby.whyNotStart(l)).toBeNull();
  });

  it('WhyNotStart_TooManySeatsForTheMap', () => {
    let l = kind(ok(lobby.join(fresh(), 'Mara', 5)), 2, 'Computer');
    l = ok(lobby.setMap(l, 'tiny', 'Tiny', twoZoneJson()));
    expect(lobby.whyNotStart(l)).toBe('Tiny has only 2 start zones.');
  });

  it('StartZones_FollowSeatOrder_SkippingClosed', () => {
    const l = kind(ok(lobby.join(fresh(), 'Mara', 5)), 3, 'Computer');
    expect(lobby.zoneOf(l, 0)).toBe(0);
    expect(lobby.zoneOf(l, 1)).toBe(1);
    expect(lobby.zoneOf(l, 2)).toBeNull();
    expect(lobby.zoneOf(l, 3)).toBe(2);
  });

  it('ViewFor_HidesOtherArmiesUnlessShown', () => {
    const l = ok(lobby.setArmy(ok(lobby.setArmy(ok(lobby.join(fresh(), 'Mara', 5)), 0, small, cards)), 1, ['warden_halveth'], cards));
    const hidden = lobby.viewFor(l, 1).lobby;
    expect(hidden.seats[0]!.army).toEqual([]);
    expect([...hidden.seats[1]!.army]).toEqual(['warden_halveth']);
    const shown = lobby.viewFor(ok(lobby.setArmiesShown(l, true)), 1).lobby;
    expect([...shown.seats[0]!.army]).toEqual(small);
  });

  it('LobbyMessages_RoundTrip', () => {
    const l = ok(lobby.setArmy(ok(lobby.join(fresh(), 'Mara', 5)), 0, small, cards));
    const back = roundTrip({ lobby: lobby.viewFor(l, 0), yourSeat: 0 });
    expect(back.yourSeat).toBe(0);
    const b = back.lobby.lobby;
    expect([b.mapId, b.mapName, b.boardJson, b.armiesShown]).toEqual([l.mapId, l.mapName, l.boardJson, l.armiesShown]);
    expect([...b.zoneSizes]).toEqual([...l.zoneSizes]);
    for (let i = 0; i < l.seats.length; i++) {
      expect({ ...b.seats[i]!, army: [] }).toEqual({ ...l.seats[i]!, army: [] });
      expect([...b.seats[i]!.army]).toEqual([...l.seats[i]!.army]);
    }
    const takeSeat = roundTrip<OnlineClientMessage>({ kind: 'lobby', action: { kind: 'takeSeat', seat: 3 } });
    expect(takeSeat).toEqual({ kind: 'lobby', action: { kind: 'takeSeat', seat: 3 } });
    const setArmy = roundTrip<OnlineClientMessage>({ kind: 'lobby', action: { kind: 'setArmy', cardIds: small } });
    expect(setArmy.kind === 'lobby' && setArmy.action.kind === 'setArmy' && setArmy.action.cardIds).toEqual(small);
    const setReady = roundTrip<OnlineClientMessage>({ kind: 'lobby', action: { kind: 'setReady', ready: true } });
    expect(setReady.kind === 'lobby' && setReady.action.kind === 'setReady' && setReady.action.ready).toBe(true);
  });

  it('SetRules_ClearsReady', () => {
    let l = ok(lobby.setReady(ok(lobby.setArmy(fresh(), 0, small, cards)), 0, true, cards));
    l = ok(lobby.setRules(l, { rounds: 8, armyPoints: 300, draftStyle: 'Copies' }));
    expect(l.seats[0]!.ready).toBe(false);
    expect(l.rules.rounds).toBe(8);
  });

  it('SetRules_RefusesBadValues', () => {
    const bad: MatchRules = { rounds: 3, armyPoints: 300, draftStyle: 'Copies' };
    fails(lobby.setRules(fresh(), bad), validateMatchRules(bad) as string);
    const bad2: MatchRules = { rounds: 12, armyPoints: 175, draftStyle: 'Copies' };
    fails(lobby.setRules(fresh(), bad2), validateMatchRules(bad2) as string);
  });

  it('SetRules_ToOnePerMatch_ClearsArmies', () => {
    let l = ok(lobby.setArmy(ok(lobby.join(fresh(), 'Mara', 5)), 0, small, cards));
    l = ok(lobby.setRules(l, { rounds: 12, armyPoints: 300, draftStyle: 'OnePerArmy' }));
    expect([...l.seats[0]!.army]).toEqual(small); // other styles keep armies
    l = ok(lobby.setRules(l, { rounds: 12, armyPoints: 300, draftStyle: 'OnePerMatch' }));
    for (const s of l.seats) expect(s.army).toEqual([]);
  });

  it('SetRules_LowerBudget_KeepsArmyButRefusesReady', () => {
    let l = ok(lobby.setArmy(fresh(), 0, big, cards));
    l = ok(lobby.setRules(l, { rounds: 12, armyPoints: 150, draftStyle: 'Copies' }));
    expect([...l.seats[0]!.army]).toEqual(big);
    const [, error] = lobby.setReady(l, 0, true, cards);
    expect(error).toContain('budget');
  });

  it('SetArmy_UsesTheLobbysBudget', () => {
    const l = ok(lobby.setRules(fresh(), { rounds: 12, armyPoints: 150, draftStyle: 'Copies' }));
    expect(lobby.setArmy(l, 0, big, cards)[1]).toContain('budget is 150');
  });

  it('SetArmy_OnePerArmy_RefusesRepeat', () => {
    const l = ok(lobby.setRules(fresh(), { rounds: 12, armyPoints: 300, draftStyle: 'OnePerArmy' }));
    expect(lobby.setArmy(l, 0, ['gaol_sentinels', 'gaol_sentinels'], cards)[1]).toContain('only once');
    expect(lobby.setArmy(fresh(), 0, ['gaol_sentinels', 'gaol_sentinels'], cards)[1]).toBeNull();
  });

  it('SetArmy_OnePerMatch_Refused', () => {
    const l = ok(lobby.setRules(fresh(), turnRules));
    fails(lobby.setArmy(l, 0, small, cards), 'Under one per match, armies are drafted in turns.');
  });

  it('WhyNotStart_ArmyThatBreaksTheRules', () => {
    let l = ok(lobby.setArmy(kind(fresh(), 1, 'Computer'), 1, big, cards));
    l = ok(lobby.setReady(ok(lobby.setArmy(l, 0, small, cards)), 0, true, cards));
    expect(lobby.whyNotStart(l, cards)).toBeNull();
    l = ok(lobby.setRules(l, { rounds: 12, armyPoints: 200, draftStyle: 'Copies' }));
    l = ok(lobby.setReady(l, 0, true, cards));
    expect(lobby.whyNotStart(l, cards)).toBe('Computer: Army costs 220, budget is 200.');
  });

  it('Lobby_RoundTripsRules', () => {
    const l = ok(lobby.setRules(fresh(), { rounds: 9, armyPoints: 450, draftStyle: 'OnePerArmy' }));
    const back = roundTrip({ lobby: lobby.viewFor(l, 0), yourSeat: 0 });
    expect(back.lobby.lobby.rules).toEqual(l.rules);
  });

  it('StartTurnDraft_NeedsOnePerMatchAndSettledSeats', () => {
    expect(lobby.startTurnDraft(ok(lobby.join(fresh(), 'Mara', 5)), cards, 1n)[1]).toContain('one per match');
    fails(lobby.startTurnDraft(ok(lobby.setRules(fresh(), turnRules)), cards, 1n), 'Fill or close the open seats.');
    const l = ok(lobby.startTurnDraft(turnLobby(), cards, 1n));
    expect(l.turnDraft).not.toBeNull();
    expect(l.turnDraft!.seats.map((s) => s.seat).sort()).toEqual([0, 1]);
    expect(l.turnDraft!.seats.find((s) => s.seat === 0)!.zoneSize).toBe(l.zoneSizes[0]);
  });

  it('TurnDraft_Done_SetsArmies', () => {
    const l = playDraft(ok(lobby.startTurnDraft(turnLobby(), cards, 3n)));
    expect(draftDone(l.turnDraft!)).toBe(true);
    for (const s of l.seats.filter((x) => x.kind === 'Human' || x.kind === 'Computer')) expect(s.army.length).toBeGreaterThan(0);
    expect(l.seats[0]!.army.filter((c) => l.seats[1]!.army.includes(c))).toEqual([]);
    expect([...picksOf(l.turnDraft!, 1)].sort()).toEqual([...l.seats[1]!.army].sort());
  });

  it('SetRules_DuringDraft_Cancels', () => {
    let l = ok(lobby.startTurnDraft(turnLobby(), cards, 1n));
    l = ok(lobby.setRules(l, { ...turnRules, rounds: 8 }));
    expect(l.turnDraft).toBeNull();
    const done = playDraft(ok(lobby.startTurnDraft(turnLobby(), cards, 1n)));
    const changed = ok(lobby.setMap(done, 'ridge', 'Chainridge', ridgeJson));
    expect(changed.turnDraft).toBeNull();
    for (const s of changed.seats) expect(s.army).toEqual([]);
  });

  it('Leave_DuringDraft_CancelsAndClearsArmies', () => {
    let l = ok(lobby.startTurnDraft(turnLobby(), cards, 2n));
    const seat = draftTurn(l.turnDraft!) as number;
    l = ok(lobby.turnDraftPick(l, seat, draftOptions(l.turnDraft!, seat)[0] as string, cards));
    l = ok(lobby.leave(l, 5));
    expect(l.turnDraft).toBeNull();
    for (const s of l.seats) expect(s.army).toEqual([]);
    expect(l.seats[1]!.kind).toBe('Open');
  });

  it('WhyNotStart_OnePerMatch_NeedsFinishedDraft', () => {
    let l = turnLobby();
    expect(lobby.whyNotStart(l)).toBe('Draft the armies first.');
    fails(lobby.setReady(l, 0, true, cards), 'Draft the armies first.');
    l = ok(lobby.startTurnDraft(l, cards, 4n));
    expect(lobby.whyNotStart(l)).toBe('Draft the armies first.');
    l = playDraft(l);
    l = ok(lobby.setReady(ok(lobby.setReady(l, 0, true, cards)), 1, true, cards));
    expect(lobby.whyNotStart(l, cards)).toBeNull();
  });

  it('ViewFor_OnePerMatch_ShowsEveryArmy', () => {
    const l = playDraft(ok(lobby.startTurnDraft(turnLobby(), cards, 3n)));
    expect(lobby.viewFor(l, 1).lobby.seats[0]!.army.length).toBeGreaterThan(0);
  });

  it('Lobby_RoundTripsTurnDraft', () => {
    let l = ok(lobby.startTurnDraft(turnLobby(), cards, 6n));
    for (let i = 0; i < 3; i++) {
      const seat = draftTurn(l.turnDraft!) as number;
      const options = draftOptions(l.turnDraft!, seat);
      l = ok(lobby.turnDraftPick(l, seat, options[options.length - 1]!, cards));
    }
    const back = roundTrip({ lobby: lobby.viewFor(l, 1), yourSeat: 1 }).lobby.lobby.turnDraft!;
    expect(draftTurn(back)).toBe(draftTurn(l.turnDraft!));
    const byKey = (m: ReadonlyMap<string, number>) => [...m].sort(([a], [b]) => (a < b ? -1 : 1));
    expect(byKey(back.taken)).toEqual(byKey(l.turnDraft!.taken));
    for (const seat of [0, 1]) expect([...picksOf(back, seat)]).toEqual([...picksOf(l.turnDraft!, seat)]);
    expect(roundTrip({ lobby: lobby.viewFor(turnLobby(), 0), yourSeat: 0 }).lobby.lobby.turnDraft).toBeNull();
    const pick = roundTrip<OnlineClientMessage>({ kind: 'draftPick', gameId: 1, cardId: 'c1' });
    expect(pick.kind === 'draftPick' && pick.cardId).toBe('c1');
    const pass = roundTrip<OnlineClientMessage>({ kind: 'draftPick', gameId: 1, cardId: null });
    expect(pass.kind === 'draftPick' && pass.cardId).toBeNull();
  });

  it("[web] viewFor never carries the turn draft's seed", () => {
    const l = ok(lobby.startTurnDraft(turnLobby(), cards, 6n));
    expect(l.turnDraft!.seed).toBe(6n);
    expect(lobby.viewFor(l, 1).lobby.turnDraft!.seed).toBe(0n);
    expect(lobby.viewFor(playDraft(l), 0).lobby.turnDraft!.seed).toBe(0n);
    expect(lobby.viewFor(fresh(), 0).lobby.turnDraft).toBeNull();
  });

  it('[web] a seat that does not exist is refused', () => {
    const l = fresh();
    for (const seat of [-1, 8]) {
      fails(lobby.setKind(l, seat, 'Open'), 'No such seat.');
      fails(lobby.setTeam(l, seat, 1), 'No such seat.');
      fails(lobby.setReady(l, seat, true, cards), 'No such seat.');
    }
  });

  it('[web] seatNewcomer seats someone without a seat in the open seat they chose, as join would', () => {
    const l = kind(kind(fresh(), 2, 'Open'), 3, 'Open');
    const sat = ok(lobby.seatNewcomer(l, 5, '  Mara ', 3));
    expect([sat.seats[3]!.kind, sat.seats[3]!.name, sat.seats[3]!.peer]).toEqual(['Human', 'Mara', 5]);
    expect(sat.seats[1]!.kind).toBe('Open'); // the seat chosen, not the first open one
    fails(lobby.seatNewcomer(l, 5, 'Mara', 0), 'That seat is taken.');
    fails(lobby.seatNewcomer(l, 5, 'Mara', 4), 'That seat is taken.'); // closed
    fails(lobby.seatNewcomer(l, 5, 'Mara', 9), 'That seat is taken.');
    fails(lobby.seatNewcomer(l, 5, 'travis', 2), 'Someone in the lobby is already called travis.');
    fails(lobby.seatNewcomer(l, 5, ' ', 2), 'Enter a name first.');
    fails(lobby.seatNewcomer(sat, 5, 'Mara', 2), 'You already have a seat.');
  });
});
