// The online lobby (Godot LobbyPanel.cs): the room link to send friends, the map and the match settings, the eight seats
// (who sits there, the team, the army and Ready), your army, Ready and Start. Everyone sees the same controls; only the
// host's work (the others are greyed), and only the host gets Kick, New link, Start and the seat requests. The server
// decides everything: a refusal comes back as the line under the buttons, and the lobby shown is always the server's.
import { useState } from 'preact/hooks';
import { type Lobby as LobbyState, type Seat, whyNotStart, zoneOf } from '@shackle/lobby';
import { type LobbyAction, type RoomInfo } from '@shackle/protocol';
import { type UnitCard, draftCost, draftDone, validateDraft } from '@shackle/rules';
import { type GameMap } from '../data';
import { RulesControls } from './MatchSettings';
import { seatCss } from './names';

export type LobbyProps = {
  readonly room: RoomInfo;
  readonly isHost: boolean;
  readonly cards: ReadonlyMap<string, UnitCard>;
  readonly maps: readonly GameMap[];
  /** The link to send friends. */
  readonly link: string;
  /** The last refusal of something you asked (the server's words). */
  readonly refusal: string | null;
  readonly notices: readonly string[];
  readonly act: (action: LobbyAction) => void;
  /** Draft your own army (the draft screen, whose Start sends it). */
  readonly onDraftArmy: () => void;
  /** Open the turn draft (one per match). */
  readonly onOpenTurnDraft: () => void;
  readonly onLeave: () => void;
};

/** The kinds the host can give a seat. */
const HOST_KINDS = ['Open', 'Computer', 'Closed'] as const;
const TEAMS = [0, 1, 2, 3, 4, 5, 6, 7];
/** How many notices the lobby shows (the newest). */
const NOTICES_SHOWN = 5;

/** The host's name, or null while nobody is host. */
export function hostName(room: RoomInfo): string | null {
  return room.hostSeat === null ? null : (room.lobby.lobby.seats[room.hostSeat]?.name ?? null);
}

/** What a seat's army line says: its points and whether it fits, hidden, or still to come. */
export function armyStatus(lobby: LobbyState, seat: Seat, mine: boolean, cards: ReadonlyMap<string, UnitCard>): string {
  if (seat.kind === 'Open' || seat.kind === 'Closed') return '';
  const turns = lobby.rules.draftStyle === 'OnePerMatch';
  if (seat.army.length === 0) {
    if (turns) return lobby.turnDraft === null ? 'Waiting for the draft' : 'Drafting…';
    if (seat.kind === 'Computer') return 'Drafts at the start';
    return !mine && !lobby.armiesShown ? 'Army hidden' : 'No army yet';
  }
  const points = `${draftCost(cards, seat.army)} points`;
  const zone = zoneOf(lobby, seat.index);
  const size = zone === null ? undefined : lobby.zoneSizes[zone];
  const why = size === undefined ? 'no start zone' : validateDraft(cards, seat.army, lobby.rules.armyPoints, size, lobby.rules.draftStyle);
  return why === null ? points : `${points} · doesn't fit: ${why}`;
}

function seatName(seat: Seat, mine: boolean): string {
  if (seat.kind === 'Open') return 'Open';
  if (seat.kind === 'Closed') return 'Closed';
  return `${seat.name ?? ''}${mine ? ' (you)' : ''}${seat.away ? ' (away)' : ''}`;
}

function CopyLink(props: { readonly link: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (): void => {
    const done = (): void => setCopied('Copied!');
    const fail = (): void => setCopied('Select the link and copy it.');
    try {
      const write = navigator.clipboard?.writeText(props.link);
      if (write === undefined) fail();
      else void write.then(done, fail);
    } catch {
      fail();
    }
  };
  return (
    <div class="lobby-link">
      <span class="setting-caption">Room link</span>
      <input class="text-input link-input" type="text" readOnly value={props.link} aria-label="Room link"
        onFocus={(e) => (e.target as HTMLInputElement).select()} />
      <button type="button" class="button" onClick={copy}>Copy link</button>
      {copied !== null && <span class="lobby-hint" role="status">{copied}</span>}
    </div>
  );
}

export function Lobby(props: LobbyProps) {
  const { room, isHost, cards, act } = props;
  const lobby = room.lobby.lobby;
  const mySeat = room.yourSeat;
  const me = mySeat === null ? null : (lobby.seats[mySeat] ?? null);
  const turns = lobby.rules.draftStyle === 'OnePerMatch';
  const draft = lobby.turnDraft;
  const why = whyNotStart(lobby);
  const host = hostName(room);
  const off = !isHost;

  return (
    <div class="screen-dim">
      <div class="panel modal lobby" role="dialog" aria-label="Lobby">
        <h2 class="heading">Lobby: {lobby.mapName}</h2>
        <CopyLink link={props.link} />
        <div class="lobby-line">
          <span>{host === null ? 'Waiting for a host' : `Host: ${host}`}</span>
          <span>Room code {room.code}</span>
          {isHost && (
            <button type="button" class="button small" title="A fresh link: the old one stops working."
              onClick={() => act({ kind: 'newLink' })}>New link</button>
          )}
        </div>

        <div class="lobby-columns">
          <div class="lobby-settings">
            <div class="setting-row">
              <span class="setting-caption">Map</span>
              <select aria-label="Map" value={lobby.mapId} disabled={off}
                onChange={(e) => act({ kind: 'setMap', mapId: (e.target as HTMLSelectElement).value })}>
                {props.maps.map((m) => <option value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <RulesControls rules={lobby.rules} disabled={off} onChange={(rules) => act({ kind: 'setRules', rules })} />
            <div class="setting-row">
              <span class="setting-caption">Armies while drafting</span>
              <select aria-label="Armies while drafting" value={lobby.armiesShown ? 'shown' : 'hidden'} disabled={off || turns}
                title={turns ? 'Picks are public in a turn draft.' : undefined}
                onChange={(e) => act({ kind: 'setArmiesShown', shown: (e.target as HTMLSelectElement).value === 'shown' })}>
                <option value="hidden">Hidden</option>
                <option value="shown">Shown</option>
              </select>
            </div>
          </div>

          <table class="lobby-seats">
            <tbody>
              {lobby.seats.map((seat) => {
                const mine = seat.index === mySeat;
                const isHostSeat = seat.index === room.hostSeat;
                const label = `Seat ${seat.index + 1}`;
                const ready = seat.kind === 'Human' ? seat.ready : seat.kind === 'Computer' && (!turns || (draft !== null && draftDone(draft)));
                return (
                  <tr class={`seat-row kind-${seat.kind.toLowerCase()}${mine ? ' mine' : ''}`} data-seat={seat.index}>
                    <td class="seat-index" style={{ color: seat.kind === 'Closed' ? undefined : seatCss(zoneOf(lobby, seat.index) ?? seat.index) }}>{label}</td>
                    <td class="seat-name">
                      {seatName(seat, mine)}
                      <div class="seat-army">{armyStatus(lobby, seat, mine, cards)}</div>
                    </td>
                    <td>
                      {seat.kind === 'Human' || isHostSeat ? <span class="seat-kind">Player</span> : (
                        <select aria-label={`${label} kind`} value={seat.kind} disabled={off}
                          onChange={(e) => act({ kind: 'setKind', seat: seat.index, seatKind: (e.target as HTMLSelectElement).value as (typeof HOST_KINDS)[number] })}>
                          {HOST_KINDS.map((k) => <option value={k}>{k}</option>)}
                        </select>
                      )}
                    </td>
                    <td>
                      {seat.kind !== 'Closed' && (
                        <select aria-label={`${label} team`} value={String(seat.team)} disabled={off}
                          onChange={(e) => act({ kind: 'setTeam', seat: seat.index, team: Number((e.target as HTMLSelectElement).value) })}>
                          {TEAMS.map((t) => <option value={String(t)}>Team {t + 1}</option>)}
                        </select>
                      )}
                    </td>
                    <td class={`seat-ready${ready ? ' is-ready' : ''}`}>
                      {seat.kind === 'Human' || seat.kind === 'Computer' ? (ready ? 'Ready' : 'Not ready') : ''}
                    </td>
                    <td class="seat-actions">
                      {seat.kind === 'Open' && !mine && (
                        <button type="button" class="button small" onClick={() => act({ kind: 'takeSeat', seat: seat.index })}>Take seat</button>
                      )}
                      {isHost && seat.kind === 'Human' && !mine && (
                        <button type="button" class="button small" onClick={() => act({ kind: 'kick', seat: seat.index })}>Kick</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {isHost && room.requests.length > 0 && (
          <ul class="lobby-requests" aria-label="Seat requests">
            {room.requests.map((r) => (
              <li>
                {r.name} asks for seat {r.seat + 1}.
                <button type="button" class="button small" onClick={() => act({ kind: 'answerRequest', requestId: r.id, approve: true })}>Approve</button>
                <button type="button" class="button small" onClick={() => act({ kind: 'answerRequest', requestId: r.id, approve: false })}>Decline</button>
              </li>
            ))}
          </ul>
        )}

        <div class="lobby-buttons">
          {turns ? (
            <>
              {isHost && (draft === null || draftDone(draft)) && (
                <button type="button" class="button" title="Everyone takes turns picking cards; each card goes to one army."
                  disabled={lobby.seats.some((s) => s.kind === 'Open')} onClick={() => act({ kind: 'startTurnDraft' })}>
                  {draft === null ? 'Start draft' : 'Draft again'}
                </button>
              )}
              <button type="button" class="button" disabled={draft === null || me === null} onClick={props.onOpenTurnDraft}>Open the draft</button>
            </>
          ) : (
            <button type="button" class="button" disabled={me === null} onClick={props.onDraftArmy}>Your army</button>
          )}
          <button type="button" class="button" disabled={me === null || (!me.ready && me.army.length === 0)}
            aria-pressed={me?.ready ?? false} onClick={() => act({ kind: 'setReady', ready: !(me?.ready ?? false) })}>
            {me?.ready ? 'Not ready' : 'Ready'}
          </button>
          {isHost && (
            <button type="button" class="button start" disabled={why !== null} onClick={() => act({ kind: 'startMatch' })}>Start</button>
          )}
          <button type="button" class="button" onClick={props.onLeave}>Leave room</button>
        </div>
        <p class="lobby-why" role="status">
          {isHost ? (why ?? 'Everyone is ready.') : 'The host starts the match once everyone is ready.'}
        </p>
        {mySeat === null && <p class="lobby-hint">You have no seat yet: take an open one.</p>}
        {props.refusal !== null && <p class="online-line problem" role="alert">{props.refusal}</p>}
        {props.notices.length > 0 && (
          <ul class="lobby-notices" aria-label="Notices">
            {props.notices.slice(-NOTICES_SHOWN).map((n) => <li>{n}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
