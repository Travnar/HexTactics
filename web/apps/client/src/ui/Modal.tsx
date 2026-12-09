// A framed panel centered over a dimmed screen (Godot Ui.FillCentered with dim), and a yes-or-no question on one
// (Godot ConfirmationDialog). Esc is the app's, which closes whatever is on top.
import { type ComponentChildren } from 'preact';

export function Modal(props: { readonly children: ComponentChildren; readonly width?: number; readonly label?: string; readonly class?: string }) {
  return (
    <div class="screen-dim" role="dialog" aria-label={props.label}>
      <div class={`panel modal ${props.class ?? ''}`} style={props.width ? { width: `${props.width}px` } : undefined}>
        {props.children}
      </div>
    </div>
  );
}

export type ConfirmProps = {
  readonly title: string;
  readonly text: string;
  readonly ok: string;
  readonly cancel: string;
  readonly onOk: () => void;
  readonly onCancel: () => void;
};

export function Confirm(props: ConfirmProps) {
  return (
    <Modal width={440} label={props.title} class="confirm">
      <h2 class="heading">{props.title}</h2>
      <p class="modal-text">{props.text}</p>
      <div class="modal-buttons">
        <button type="button" class="button" onClick={props.onCancel} autoFocus>{props.cancel}</button>
        <button type="button" class="button" onClick={props.onOk}>{props.ok}</button>
      </div>
    </Modal>
  );
}
