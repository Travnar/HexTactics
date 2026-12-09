// @vitest-environment jsdom
// /?autoplay=1: every seat a computer, the whole match played through the real playback (instant here, the table
// stubbed), the Result screen at Game over, and the page's body marked with the phase and, at the end, data-done.
import { afterEach, describe, expect, it } from 'vitest';
import { h } from 'preact';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { App, type MatchSession } from '../src/app';
import { autoplayOptions, parseAutoplay } from '../src/dev/autoplay';
import { InlineAiRunner } from '../src/room/aiRunner';
import { stubTable } from './stubTable';

afterEach(() => {
  cleanup();
  delete document.body.dataset.phase;
  delete document.body.dataset.done;
});

describe('autoplay', () => {
  it('reads the query: speed, seed, map and opponents, with defaults', () => {
    expect(parseAutoplay('?dev=board')).toBeNull();
    expect(parseAutoplay('?autoplay=1&speed=8&seed=7&map=emberfrost&opponents=2'))
      .toEqual({ speed: 8, seed: 7n, mapId: 'emberfrost', opponents: 2 });
    expect(parseAutoplay('?autoplay=1')).toEqual({ speed: 1, seed: null, mapId: 'ridge', opponents: 1 });
    expect(parseAutoplay('?autoplay=1&speed=-2&seed=x&map=moon&opponents=9'))
      .toEqual({ speed: 1, seed: null, mapId: 'ridge', opponents: 3 });
  });

  it('autoplay reaches Game over and shows the Result screen', async () => {
    const config = parseAutoplay('?autoplay=1&speed=8&seed=7&map=ridge&opponents=1')!;
    expect(config.seed).toBe(7n);
    const sessions: MatchSession[] = [];
    const phases = new Set<string>();
    render(h(App, {
      options: autoplayOptions(config, {
        makeAi: () => new InlineAiRunner(),
        makeTable: stubTable,
        makeBackdrop: () => ({ dispose() {} }),
        instantPlayback: true,
        pacing: { minThinkMs: 0, draftPickMs: 0 },
        onSession: (s) => {
          sessions.push(s);
          s.model.subscribe(() => { if (document.body.dataset.phase) phases.add(document.body.dataset.phase); });
        },
      }),
    }));
    // Straight into the match: no title, no draft.
    expect(screen.queryByRole('button', { name: 'Play against the computer' })).toBeNull();
    await waitFor(() => expect(sessions[0]?.model.view).not.toBeNull());
    const session = sessions[0]!;
    expect(session.spectator).toBe(true);
    expect(session.model.view!.players.length).toBe(2);
    expect(document.body.dataset.done).toBeUndefined();
    await waitFor(() => expect(document.body.dataset.done).toBe('1'), { timeout: 120_000 });
    expect(document.body.dataset.phase).toBe('GameOver');
    expect(phases.has('AssignOrders')).toBe(true);
    expect(phases.has('Turns')).toBe(true);
    expect(session.model.queue.length).toBe(0);
    // The Result screen, as a watcher sees it: "<Player> wins" or Draw.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rematch' })).toBeTruthy());
    expect(screen.getByRole('heading', { name: /wins?$|^Draw$/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm orders' })).toBeNull();
  }, 150_000);

  it('a rematch clears data-done at once, and leaving the match takes the marks off', async () => {
    const sessions: MatchSession[] = [];
    render(h(App, {
      options: autoplayOptions(parseAutoplay('?autoplay=1&seed=7')!, {
        makeAi: () => new InlineAiRunner(),
        makeTable: stubTable,
        makeBackdrop: () => ({ dispose() {} }),
        instantPlayback: true,
        pacing: { minThinkMs: 0, draftPickMs: 0 },
        onSession: (s) => sessions.push(s),
      }),
    }));
    await waitFor(() => expect(document.body.dataset.done).toBe('1'), { timeout: 120_000 });
    const first = sessions[0]!.model.gameId;
    fireEvent.click(screen.getByRole('button', { name: 'Rematch' }));
    expect(document.body.dataset.done).toBeUndefined();
    await waitFor(() => expect(sessions[0]!.model.gameId).not.toBe(first));
    expect(document.body.dataset.phase).toBeDefined();
    // Main menu: the session closes and the title screen carries no marks, even as the old model would change.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Main menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(screen.getByRole('button', { name: 'Play against the computer' })).toBeTruthy();
    expect(document.body.dataset.phase).toBeUndefined();
    expect(document.body.dataset.done).toBeUndefined();
  }, 150_000);
});
