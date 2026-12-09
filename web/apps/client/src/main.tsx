// Placeholder page until the screens land (Task 8). It shows the data loaded and can run a computer-only match in the
// AI worker, as a smoke check of LocalRoom and the worker.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_MATCH_RULES } from '@shackle/rules';
import { loadGameData, mapById } from './data';
import { WorkerAiRunner } from './room/aiRunner';
import { LocalRoom } from './room/localRoom';
import { randomSeed } from './room/seed';

type Progress = { seed: bigint; round: number; phase: string; moves: number; error: string | null };

function App() {
  const data = loadGameData();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [room, setRoom] = useState<LocalRoom | null>(null);

  useEffect(() => () => room?.close(), [room]);

  const watch = (): void => {
    room?.close();
    const seed = randomSeed();
    const ai = new WorkerAiRunner();
    const next = new LocalRoom({
      board: mapById('ridge').board, cards: data.cards, humanArmy: null, opponents: 1,
      rules: DEFAULT_MATCH_RULES, seed, mapId: 'ridge',
    }, ai, { minThinkMs: 0, draftPickMs: 0 });
    let moves = 0;
    next.onMessage((m) => {
      if (m.kind === 'refused') setProgress((p) => p && { ...p, error: m.error });
      if (m.kind !== 'match') return;
      if (m.events.length > 0) moves++;
      setProgress({ seed, round: m.view.round, phase: m.view.phase, moves, error: null });
      if (m.view.phase === 'GameOver') ai.dispose();
      next.send({ kind: 'playbackDone', gameId: m.gameId });
    });
    setRoom(next);
  };

  return (
    <main style={{ fontFamily: 'serif', padding: '2rem' }}>
      <h1>Shackle</h1>
      <p>{data.cards.size} cards, {data.armies.size} preset armies, maps: {data.maps.map((m) => m.name).join(', ')}.</p>
      <button type="button" onClick={watch}>Watch the computer play</button>
      {progress && (
        <p data-phase={progress.phase}>
          Seed {progress.seed.toString()}: round {progress.round}, {progress.phase}, {progress.moves} moves
          {progress.error && ` (${progress.error})`}
        </p>
      )}
    </main>
  );
}

const root = document.getElementById('app')!;
const devPage = new URLSearchParams(window.location.search).get('dev');
if (devPage === 'board') {
  // Dev page: the table and terrain (src/dev/boardPreview.tsx), loaded on its own so the main page stays light.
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
} else {
  render(<App />, root);
}
