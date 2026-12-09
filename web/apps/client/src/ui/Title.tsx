// The first screen (Godot TitleScreen.cs): the logo over the slowly circling board, darkened at the edges, with the menu
// on a framed panel under it. Online play and the map builder are not in the browser game yet: greyed, "coming soon".
// There is no Quit in a browser.

import { assetUrl } from '../table/gltf';

export type TitleProps = {
  readonly onPlay: () => void;
  readonly onHowToPlay: () => void;
  readonly onSettings: () => void;
};

export function Title(props: TitleProps) {
  return (
    <div class="title-screen">
      <div class="vignette" />
      <div class="title-column">
        <img class="logo" src={assetUrl('assets/ui/logo.png')} alt="Shackle" />
        <div class="panel menu">
          <button type="button" class="button menu-button" onClick={props.onPlay} autoFocus>Play against the computer</button>
          <button type="button" class="button menu-button" disabled title="Coming soon">
            Play online <span class="soon">coming soon</span>
          </button>
          <button type="button" class="button menu-button" disabled title="Coming soon">
            Map builder <span class="soon">coming soon</span>
          </button>
          <button type="button" class="button menu-button" onClick={props.onHowToPlay}>How to play</button>
          <button type="button" class="button menu-button" onClick={props.onSettings}>Settings</button>
        </div>
      </div>
    </div>
  );
}
