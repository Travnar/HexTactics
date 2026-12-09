// The entry point: with no query string, the game (src/app.tsx). The dev pages stay at /?dev=board|dice|cards|playback,
// and /?autoplay=1 watches an all-computer match through the game itself.
import { render } from 'preact';

const root = document.getElementById('app')!;
const devPage = new URLSearchParams(window.location.search).get('dev');
if (devPage === 'board') {
  // Dev page: the table and terrain (src/dev/boardPreview.tsx), loaded on its own.
  void import('./dev/boardPreview').then(({ BoardPreview }) => render(<BoardPreview />, root));
} else if (devPage === 'dice') {
  // Dev page: the dice tray (src/dev/dicePreview.tsx), loaded on its own like the board preview.
  void import('./dev/dicePreview').then(({ DicePreview }) => render(<DicePreview />, root));
} else if (devPage === 'cards') {
  // Dev page: the card table, order tray, HUD, log and attack preview over a real game (src/dev/cardsPreview.tsx).
  void import('./dev/cardsPreview').then(({ CardsPreview }) => render(<CardsPreview />, root));
} else if (devPage === 'playback') {
  // Dev page: an all-computer match played through the table, figures, dice, HUD and sounds (src/dev/playbackPreview.tsx).
  void import('./dev/playbackPreview').then(({ PlaybackPreview }) => render(<PlaybackPreview />, root));
} else if (new URLSearchParams(window.location.search).has('autoplay')) {
  // /?autoplay=1&speed=8&seed=N&map=ridge&opponents=1: the game with every seat a computer (src/dev/autoplay.ts).
  void Promise.all([import('./app'), import('./dev/autoplay')]).then(([{ App }, { autoplayOptions, parseAutoplay }]) => {
    const config = parseAutoplay(window.location.search);
    render(<App options={config === null ? undefined : autoplayOptions(config)} />, root);
  });
} else {
  // The game, in its own chunk too, so a dev page doesn't load it.
  void import('./app').then(({ App }) => render(<App />, root));
}
