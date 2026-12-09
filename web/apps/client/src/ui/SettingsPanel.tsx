// Settings (Godot SettingsPanel.cs): master volume, mute and game speed. Changes take effect at once; Back (or Esc) saves
// them and closes the panel. Game speed scales playback, the dice and the computer's pauses (pacing.ts).
import { soundBank } from '../audio/soundBank';
import { type Settings, GAME_SPEEDS } from '../settings';
import { Modal } from './Modal';

export type SettingsPanelProps = {
  readonly settings: Settings;
  readonly onChange: (s: Settings) => void;
  /** Saves and closes. */
  readonly onClose: () => void;
};

export function SettingsPanel(props: SettingsPanelProps) {
  const s = props.settings;
  return (
    <Modal width={480} label="Settings">
      <h2 class="heading">Settings</h2>
      <div class="setting-row">
        <label class="setting-caption" for="master-volume">Master volume</label>
        <input id="master-volume" type="range" min={0} max={1} step={0.05} value={s.volume} class="slider"
          onInput={(e) => props.onChange({ ...s, volume: Number((e.target as HTMLInputElement).value) })}
          onChange={() => soundBank.play('click')} />
        <span class="setting-value">{Math.round(s.volume * 100)}%</span>
      </div>
      <div class="setting-row">
        <span class="setting-caption">Sound</span>
        <button type="button" class={`button choice${s.muted ? ' chosen' : ''}`} aria-pressed={s.muted}
          onClick={() => props.onChange({ ...s, muted: !s.muted })}>
          {s.muted ? 'Muted' : 'Sound on'}
        </button>
      </div>
      <div class="setting-row">
        <span class="setting-caption">Game speed</span>
        <div class="choice-row" role="radiogroup" aria-label="Game speed">
          {GAME_SPEEDS.map((v) => (
            <button type="button" class={`button choice${s.gameSpeed === v ? ' chosen' : ''}`} role="radio" aria-checked={s.gameSpeed === v}
              onClick={() => props.onChange({ ...s, gameSpeed: v })}>
              ×{v}
            </button>
          ))}
        </div>
      </div>
      <p class="setting-note">Game speed sets how fast dice, moves and banners play out.</p>
      <div class="modal-buttons">
        <button type="button" class="button" onClick={props.onClose} autoFocus>Back</button>
      </div>
    </Modal>
  );
}
