// /?autoplay=1: a match with every seat a computer, watched from the start to the Result screen. It plays every event
// through the real playback, table and dice, so a browser check (or a person) can watch a whole match. The page's
// <body> carries `data-phase` (the phase the table shows) and, once the Result screen is up, `data-done="1"`, so a
// script can wait on it. Query options:
//   &speed=N        game speed, any number above 0 (default 1; 8 for a quick check)
//   &seed=N         the room's seed (default random)
//   &map=ridge|emberfrost (default ridge)
//   &opponents=1..3 computer seats besides the first (default 1)
// Nothing is saved: the settings stay as they were.
import { MAP_IDS, type MapId } from '../data';
import { type AppOptions, type MatchSession } from '../app';

export type AutoplayConfig = {
  readonly speed: number;
  /** Null: a random seed. */
  readonly seed: bigint | null;
  readonly mapId: MapId;
  readonly opponents: number;
};

/** The autoplay options in a query string, or null when it doesn't ask for autoplay. Bad values fall back. */
export function parseAutoplay(search: string): AutoplayConfig | null {
  const q = new URLSearchParams(search);
  const flag = q.get('autoplay');
  if (flag === null || flag === '0' || flag === 'false') return null;
  const speed = Number(q.get('speed') ?? '1');
  let seed: bigint | null = null;
  const rawSeed = q.get('seed');
  if (rawSeed !== null && /^\d+$/.test(rawSeed)) seed = BigInt(rawSeed);
  const map = q.get('map') ?? '';
  const mapId: MapId = (MAP_IDS as readonly string[]).includes(map) ? (map as MapId) : 'ridge';
  const n = Math.trunc(Number(q.get('opponents') ?? '1'));
  return {
    speed: Number.isFinite(speed) && speed > 0 ? speed : 1,
    seed,
    mapId,
    opponents: Number.isFinite(n) ? Math.min(3, Math.max(1, n)) : 1,
  };
}

/**
 * Marks the page's body with the phase shown, and data-done once the Result screen is up (Game over, nothing left to
 * play). Returns the cleanup: it stops listening and takes both marks off.
 */
function markBody(session: MatchSession, body: HTMLElement): () => void {
  const mark = (): void => {
    const v = session.model.view;
    body.dataset.phase = v === null ? 'Setup' : v.phase;
    if (v !== null && v.phase === 'GameOver' && session.model.queue.length === 0) body.dataset.done = '1';
    else delete body.dataset.done;
  };
  mark();
  const off = session.model.subscribe(mark);
  return () => {
    off();
    delete body.dataset.phase;
    delete body.dataset.done;
  };
}

/** The App's options for an autoplay match: straight to the table, every seat a computer, nothing saved. */
export function autoplayOptions(config: AutoplayConfig, over: Partial<AppOptions> = {}, body: HTMLElement = document.body): AppOptions {
  const fixed = config.seed;
  const marks = new Map<MatchSession, () => void>();
  return {
    store: null,
    ...over,
    ...(fixed !== null ? { seed: () => fixed } : {}),
    autoplay: { mapId: config.mapId, opponents: config.opponents, speed: config.speed },
    onSession: (s) => {
      marks.set(s, markBody(s, body));
      over.onSession?.(s);
    },
    // A rematch is a new match: not done, from the moment it is asked for.
    onRestart: (s) => {
      delete body.dataset.done;
      over.onRestart?.(s);
    },
    // Leaving the match (Main menu) takes the marks off, so the title screen or a later match doesn't carry them.
    onSessionEnd: (s) => {
      marks.get(s)?.();
      marks.delete(s);
      over.onSessionEnd?.(s);
    },
  };
}
