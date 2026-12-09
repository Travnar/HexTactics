// Play online (Godot OnlinePanel.cs, with the address, port and password replaced by a room link): your name, Create
// room on a map of your choice, or Join with a room's code. Opening a room link fills the code in. A problem (no name, a
// code that can't be right, the server's refusal or no server at all) shows in a line under the buttons.
import { useState } from 'preact/hooks';
import { isRoomCode, normalizeRoomCode } from '@shackle/protocol';
import { type GameMap, type MapId } from '../data';
import { MAX_NAME_LENGTH } from '../online/identity';

export const NAME_PROBLEM = `Enter a name of 1 to ${MAX_NAME_LENGTH} characters.`;
export const CODE_PROBLEM = 'A room code is 6 letters and numbers, like K7MPQR.';

export type OnlinePanelProps = {
  readonly name: string;
  readonly code: string;
  readonly maps: readonly GameMap[];
  /** "Connecting…" or "Joining the room…" while waiting; the buttons wait too. */
  readonly busy: string | null;
  /** The last problem: the server's refusal, or no server. */
  readonly problem: string | null;
  readonly onCreate: (name: string, mapId: MapId) => void;
  readonly onJoin: (name: string, code: string) => void;
  readonly onBack: () => void;
};

const validName = (s: string): boolean => s.trim().length >= 1 && s.trim().length <= MAX_NAME_LENGTH;

export function OnlinePanel(props: OnlinePanelProps) {
  const [name, setName] = useState(props.name);
  const [code, setCode] = useState(props.code);
  const [mapId, setMapId] = useState<MapId>(props.maps[0]?.id ?? 'ridge');
  const [problem, setProblem] = useState<string | null>(null);
  const shown = problem ?? props.problem;
  const busy = props.busy !== null;

  const create = (): void => {
    if (!validName(name)) { setProblem(NAME_PROBLEM); return; }
    setProblem(null);
    props.onCreate(name.trim(), mapId);
  };
  const join = (): void => {
    if (!validName(name)) { setProblem(NAME_PROBLEM); return; }
    if (!isRoomCode(code)) { setProblem(CODE_PROBLEM); return; }
    setProblem(null);
    props.onJoin(name.trim(), normalizeRoomCode(code));
  };

  return (
    <div class="screen-dim">
      <div class="panel modal online-panel" role="dialog" aria-label="Play online">
        <h2 class="heading">Play online</h2>
        <p class="modal-text">Create a room and send its link to your friends, or join a friend's room with its code.</p>
        <label class="setting-row">
          <span class="setting-caption">Your name</span>
          <input class="text-input" type="text" value={name} maxLength={MAX_NAME_LENGTH} placeholder="Enter a name"
            aria-label="Your name" autoFocus={props.name === ''} disabled={busy}
            onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <div class="setting-row">
          <span class="setting-caption">New room</span>
          <select aria-label="Map" value={mapId} disabled={busy} onChange={(e) => setMapId((e.target as HTMLSelectElement).value as MapId)}>
            {props.maps.map((m) => <option value={m.id}>{m.name}</option>)}
          </select>
          <button type="button" class="button" disabled={busy} onClick={create}>Create room</button>
        </div>
        <form class="setting-row" onSubmit={(e) => { e.preventDefault(); join(); }}>
          <span class="setting-caption">Room code</span>
          <input class="text-input code-input" type="text" value={code} maxLength={8} placeholder="ABC234" aria-label="Room code"
            autoFocus={props.name !== '' && props.code !== ''} disabled={busy}
            onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase())} />
          <button type="submit" class="button" disabled={busy}>Join</button>
        </form>
        {props.busy !== null && <p class="online-line" role="status">{props.busy}</p>}
        {props.busy === null && shown !== null && <p class="online-line problem" role="alert">{shown}</p>}
        <div class="modal-buttons">
          <button type="button" class="button" onClick={props.onBack}>Back</button>
        </div>
      </div>
    </div>
  );
}
