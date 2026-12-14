// The pause menu over a match (Godot PauseMenu.cs, offline): Resume, Restart match, Settings, How to play and Main menu.
// Restart and Main menu ask first, since both throw the match away. While it is up the match is paused: playback holds
// and the room runs no computer moves (the match screen does that). Online (`online`) the match goes on at the server
// while you pause (moves show without animation until the menu closes), and Leave room takes the place of Restart match
// (and of Main menu, which would do the same).
import { Confirm, Modal } from './Modal';

/** What the online pause menu says: the match doesn't wait. */
export const PAUSED_ONLINE = 'The match goes on while this menu is open. Moves happen without animation until you close it.';

export type PauseMenuProps = {
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onSettings: () => void;
  readonly onHowToPlay: () => void;
  readonly onMainMenu: () => void;
};

/** The question a pause-menu choice is waiting on, if any (Esc closes it first: see the app). */
export type PauseAsk = 'restart' | 'mainMenu' | 'leave' | null;

export function PauseMenu(props: PauseMenuProps & { readonly ask: PauseAsk; readonly onAsk: (a: PauseAsk) => void; readonly online?: boolean }) {
  if (props.ask === 'leave')
    return (
      <Confirm title="Leave room" text="Leave this room? The computer plays your seat until you open the room link again."
        ok="Leave" cancel="Stay" onOk={() => { props.onAsk(null); props.onMainMenu(); }} onCancel={() => props.onAsk(null)} />
    );
  if (props.online)
    return (
      <Modal width={340} label="Paused">
        <h2 class="heading">Paused</h2>
        <p class="modal-text center">{PAUSED_ONLINE}</p>
        <div class="menu-column">
          <button type="button" class="button menu-button" onClick={props.onResume} autoFocus>Resume</button>
          <button type="button" class="button menu-button" onClick={() => props.onAsk('leave')}>Leave room</button>
          <button type="button" class="button menu-button" onClick={props.onSettings}>Settings</button>
          <button type="button" class="button menu-button" onClick={props.onHowToPlay}>How to play</button>
        </div>
      </Modal>
    );
  if (props.ask === 'restart')
    return (
      <Confirm title="Restart match" text="Start this match over? The armies and the map stay the same; the dice don't."
        ok="Restart" cancel="Keep playing" onOk={() => { props.onAsk(null); props.onRestart(); }} onCancel={() => props.onAsk(null)} />
    );
  if (props.ask === 'mainMenu')
    return (
      <Confirm title="Main menu" text="Leave this match for the main menu? It can't be picked up again."
        ok="Leave" cancel="Stay" onOk={() => { props.onAsk(null); props.onMainMenu(); }} onCancel={() => props.onAsk(null)} />
    );
  return (
    <Modal width={340} label="Paused">
      <h2 class="heading">Paused</h2>
      <div class="menu-column">
        <button type="button" class="button menu-button" onClick={props.onResume} autoFocus>Resume</button>
        <button type="button" class="button menu-button" onClick={() => props.onAsk('restart')}>Restart match</button>
        <button type="button" class="button menu-button" onClick={props.onSettings}>Settings</button>
        <button type="button" class="button menu-button" onClick={props.onHowToPlay}>How to play</button>
        <button type="button" class="button menu-button" onClick={() => props.onAsk('mainMenu')}>Main menu</button>
      </div>
    </Modal>
  );
}
