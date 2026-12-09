// The result screen over the final board (Godot GameOverPanel.cs, with MatchNaming.ResultTitle and ResultDetail):
// Victory, Defeat or Draw (or "<Player> wins" when watching), the round the match ended in, each player's life left, and
// Rematch (the same armies and map, a new seed) and Main menu. Online the host chooses Rematch or Back to lobby for the
// room, everyone else waits for the host, and Main menu becomes Leave room.
import { type GameState, type PlayerId, remainingLife, teamOf } from '@shackle/rules';
import { Modal } from './Modal';
import { seatCss } from './names';

/** "Computer 2 wins", or null for a draw. */
export function winnersLine(view: GameState, name: (p: PlayerId) => string): string | null {
  if (view.isDraw || view.winningTeam === null) return null;
  const winners = view.players.filter((p) => p.team === view.winningTeam).map((p) => name(p.id));
  return `${winners.join(' and ')} ${winners.length === 1 ? 'wins' : 'win'}`;
}

/** "Victory", "Defeat", "Draw", or (watching) the winner's name and "wins". */
export function resultTitle(view: GameState, me: PlayerId | null, name: (p: PlayerId) => string): string {
  const winners = winnersLine(view, name);
  if (winners === null) return 'Draw';
  if (me === null) return winners;
  return view.winningTeam === teamOf(view, me) ? 'Victory' : 'Defeat';
}

/** Under Defeat, who won (a free-for-all has more than one other player); null otherwise. */
export function resultSubtitle(view: GameState, me: PlayerId | null, name: (p: PlayerId) => string): string | null {
  return resultTitle(view, me, name) === 'Defeat' ? winnersLine(view, name) : null;
}

export type ResultProps = {
  readonly view: GameState;
  readonly me: PlayerId | null;
  readonly playerName: (p: PlayerId) => string;
  readonly onRematch: () => void;
  readonly onMainMenu: () => void;
  /** Online: whether this browser is the room's host, and the way back to the lobby. */
  readonly online?: { readonly isHost: boolean; readonly onBackToLobby: () => void };
};

export function Result(props: ResultProps) {
  const { view } = props;
  const round = Math.min(view.round, view.rules.rounds);
  const subtitle = resultSubtitle(view, props.me, props.playerName);
  return (
    <Modal width={400} label="Result" class="result">
      <h2 class="heading result-title">{resultTitle(view, props.me, props.playerName)}</h2>
      {subtitle !== null && <p class="modal-text center result-winner">{subtitle}</p>}
      <p class="modal-text center">Ended in round {round} of {view.rules.rounds}.</p>
      <ul class="result-lives">
        {view.players.map((p) => (
          <li><span class="swatch" style={{ background: seatCss(p.id) }} /> {props.playerName(p.id)}: life {remainingLife(view, p.id)}</li>
        ))}
      </ul>
      {props.online === undefined ? (
        <div class="menu-column">
          <button type="button" class="button menu-button" onClick={props.onRematch} autoFocus>Rematch</button>
          <button type="button" class="button menu-button" onClick={props.onMainMenu}>Main menu</button>
        </div>
      ) : (
        <div class="menu-column">
          {props.online.isHost ? (
            <>
              <button type="button" class="button menu-button" onClick={props.onRematch} autoFocus>Rematch</button>
              <button type="button" class="button menu-button" onClick={props.online.onBackToLobby}>Back to lobby</button>
            </>
          ) : <p class="modal-text center waiting-host">Waiting for the host…</p>}
          <button type="button" class="button menu-button" onClick={props.onMainMenu}>Leave room</button>
        </div>
      )}
    </Modal>
  );
}
