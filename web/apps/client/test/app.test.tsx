// @vitest-environment jsdom
// The app's screens end to end, in jsdom: Title → Match settings → Draft → the match, pausing, and a rematch. Three.js
// is stubbed at the MatchScreen boundary (the table kit and the title backdrop), playback is instant, and the computer
// runs inline.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { GreedyAgent } from '@shackle/ai';
import {
  type Command, type DraftSession, type DraftStyle, type GameState, type Hex, type PlayerId, type UnitCard, draftOptions,
  draftTurn, pointsLeft,
} from '@shackle/rules';
import { type AppOptions, type MatchSession, App } from '../src/app';
import { DiceTray } from '../src/dice/diceTray';
import { type MatchTableKit, type SyncedTable } from '../src/match/matchTable';
import { OrderDraft } from '../src/match/orders';
import { type EffectHandle } from '../src/playback/player';
import { type AiRunner, InlineAiRunner } from '../src/room/aiRunner';
import { SETTINGS_KEY } from '../src/settings';

/** The table playback drives, with nothing drawn. */
function nullTable(): SyncedTable {
  const effect: EffectHandle = { set() {}, remove() {} };
  const origin = { x: 0, y: 0, z: 0 };
  return {
    sync() {}, tick() {},
    top: () => origin, spot: () => origin, position: () => null, height: () => 1, yaw: () => null,
    moveTo() {}, setYaw() {}, faceToward() {}, setPose() {}, setScale() {}, tilt() {}, hide() {},
    animated: () => false, deathSeconds: () => 0, play() {}, flash() {},
    shot: () => effect, floatText: () => effect, highlight() {}, openCoffer() {}, raise: () => false, setSpeed() {},
  };
}

/** The MatchScreen's table kit without Three.js. */
function stubTable(): MatchTableKit {
  return {
    table: nullTable(),
    dice: new DiceTray(null),
    element: document.createElement('div'),
    show() {},
    pick: () => ({ hex: null, facing: null }),
    onFrame: () => () => {},
    setPaused() {},
    frameBoard() {},
    dispose() {},
  };
}

/** An InlineAiRunner that counts the moves it is asked for. */
class SpyRunner implements AiRunner {
  readonly inner = new InlineAiRunner();
  decide = vi.fn((gameId: number, view: GameState, seat: PlayerId): Promise<Command> => this.inner.decide(gameId, view, seat));
  startGame(gameId: number, seed: bigint): void { this.inner.startGame(gameId, seed); }
  endGame(gameId: number): void { this.inner.endGame(gameId); }
  draftPick(gameId: number, session: DraftSession, seat: number, seed: bigint): Promise<string | null> {
    return this.inner.draftPick(gameId, session, seat, seed);
  }
  chooseArmy(cards: ReadonlyMap<string, UnitCard>, budget: number, zoneSize: number, seed: bigint, style: DraftStyle): Promise<readonly string[]> {
    return this.inner.chooseArmy(cards, budget, zoneSize, seed, style);
  }
  dispose = vi.fn(() => this.inner.dispose());
}

function start(over: Partial<AppOptions> = {}) {
  const sessions: MatchSession[] = [];
  const ai = new SpyRunner();
  const store = new Map<string, string>();
  render(
    <App options={{
      makeAi: () => ai,
      makeTable: stubTable,
      makeBackdrop: () => ({ dispose() {} }),
      instantPlayback: true,
      store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } },
      seed: () => 11n,
      pacing: { minThinkMs: 0, draftPickMs: 0 },
      onSession: (s) => sessions.push(s),
      ...over,
    }} />,
  );
  return { sessions, ai, store };
}

const click = (name: string | RegExp): void => { fireEvent.click(screen.getByRole('button', { name })); };
/** Esc as a real key press: from the page, bubbling through document to window. */
const esc = (): void => { fireEvent.keyDown(document.body, { key: 'Escape' }); };

/** Title → Match settings → Draft → Start with the Ironbound preset. */
async function intoMatch(sessions: MatchSession[]): Promise<MatchSession> {
  click('Play against the computer');
  click('Continue');
  click('Preset: The Ironbound');
  click('Start');
  await waitFor(() => expect(sessions[0]?.model.view).not.toBeNull());
  return sessions[0]!;
}

/** The armies in a view: each seat's card ids, in unit order. */
const armies = (v: GameState): string[][] =>
  v.players.map((p) => [...v.units.values()].filter((u) => u.owner === p.id).map((u) => u.cardId));

afterEach(() => cleanup());

describe('the app', () => {
  it('title → match settings → draft → match with a preset army', async () => {
    const { sessions } = start();
    expect(screen.getByRole('button', { name: /Play online/ })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: /Map builder/ })).toHaveProperty('disabled', true);
    expect(screen.getAllByText(/coming soon/i).length).toBeGreaterThanOrEqual(2);
    click('Play against the computer');
    expect(screen.getByRole('heading', { name: 'Match settings' })).toBeTruthy();
    click('Continue');
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
    click('Preset: The Ironbound');
    click('Start');
    await waitFor(() => expect(sessions[0]?.model.view?.phase).toBe('AssignOrders'));
    const v = sessions[0]!.model.view!;
    expect(armies(v)[0]).toEqual(['warden_halveth', 'chainspeaker_orra', 'gaol_sentinels']);
    expect(v.players.length).toBe(2);
    // The match screen: the HUD, your cards and the order tray.
    await waitFor(() => expect(screen.getByText('Round 1 of 12')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Confirm orders' })).toBeTruthy();
  });

  it('Start is disabled until the army is legal, and shows the reason', () => {
    start();
    click('Play against the computer');
    click('Continue');
    const startButton = screen.getByRole('button', { name: 'Start' });
    expect(startButton).toHaveProperty('disabled', true);
    expect(screen.getByText('Pick at least one unit.')).toBeTruthy();
    // Adding a card makes it legal; the reason goes.
    fireEvent.click(document.querySelector('.draft-row [data-card-id="warden_halveth"] .card')!);
    expect(startButton).toHaveProperty('disabled', false);
    expect(screen.queryByText('Pick at least one unit.')).toBeNull();
    expect(screen.getByText(/points · \d+ of \d+ figures/).textContent).toMatch(/^\d+ \/ 300 points/);
    // Its ✕ takes it back out, and Start is disabled again.
    click('Take Warden Halveth out');
    expect(startButton).toHaveProperty('disabled', true);
  });

  it('Esc on the draft screen goes back to match settings', () => {
    start();
    click('Play against the computer');
    click('Continue');
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
    esc();
    expect(screen.getByRole('heading', { name: 'Match settings' })).toBeTruthy();
    esc();
    expect(screen.getByRole('button', { name: 'Play against the computer' })).toBeTruthy();
  });

  it('pause stops the room from running computer moves', async () => {
    const { sessions, ai } = start();
    const { model } = await intoMatch(sessions);
    expect(ai.decide).not.toHaveBeenCalled(); // you give your orders first
    esc();
    expect(screen.getByRole('heading', { name: 'Paused' })).toBeTruthy();
    // Your orders go in (as if given just before pausing); the computer's would be next.
    const v = model.view!;
    const mine = [...v.units.values()].filter((u) => u.owner === 0).map((u) => u.id);
    let draft = OrderDraft.empty(0);
    [0, 1, 2, 3].forEach((slot) => { draft = draft.placeOnUnit(v, slot, mine[slot % mine.length]!); });
    expect(model.assignOrders(draft)).toBe(true);
    await waitFor(() => expect(model.view!.orders.has(0)).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(ai.decide).not.toHaveBeenCalled();
    click('Resume');
    await waitFor(() => expect(ai.decide).toHaveBeenCalled());
  });

  it('a board click still acts when the screen re-renders between press and release', async () => {
    // The table kit picks whatever hex the test points at.
    let at: Hex | null = null;
    let element: HTMLElement | null = null;
    const { sessions } = start({
      makeTable: () => {
        const kit = stubTable();
        element = kit.element;
        return { ...kit, pick: () => ({ hex: at, facing: null }) };
      },
    });
    const { model } = await intoMatch(sessions);
    const v0 = model.view!;
    const mine = [...v0.units.values()].filter((u) => u.owner === 0).map((u) => u.id);
    let draft = OrderDraft.empty(0);
    [0, 1, 2, 3].forEach((slot) => { draft = draft.placeOnUnit(v0, slot, mine[slot % mine.length]!); });
    expect(model.assignOrders(draft)).toBe(true);
    await waitFor(() => expect(model.view?.phase === 'Turns' && model.canAct()).toBe(true), { timeout: 10_000 });
    const ready = model.intent().highlights.ready;
    expect(ready.length).toBeGreaterThan(0);
    const figure = model.view!.figures.get(ready[0]!)!;
    const elsewhere = [...model.view!.figures.values()].find((f) => model.view!.units.get(f.unitId)!.owner !== 0)!.hex;
    // Press on your figure, slide across a hex edge (the hover re-renders the screen), come back and let go.
    at = figure.hex;
    fireEvent.pointerDown(element!, { button: 0, clientX: 100, clientY: 100 });
    at = elsewhere;
    fireEvent.pointerMove(element!, { clientX: 102, clientY: 100 });
    await waitFor(() => expect(model.hovered).toEqual(elsewhere));
    at = figure.hex;
    fireEvent.pointerMove(element!, { clientX: 101, clientY: 100 });
    fireEvent.pointerUp(element!, { button: 0, clientX: 101, clientY: 100 });
    expect(model.selection.kind).not.toBe('none');
  });

  it('rematch starts a new game id with the same armies', async () => {
    const { sessions, ai } = start();
    // The shortest match: 6 rounds.
    click('Play against the computer');
    for (let i = 0; i < 6; i++) click('Fewer rounds');
    click('Continue');
    click('Preset: The Ironbound');
    click('Start');
    await waitFor(() => expect(sessions[0]?.model.view).not.toBeNull());
    const { model, room } = sessions[0]!;
    // You are played by a greedy agent from your own view, through the room.
    const agent = new GreedyAgent(5n);
    let answered: GameState | null = null;
    const act = (): void => queueMicrotask(() => {
      const view = model.view;
      if (view === null || view === answered || !model.canAct()) return;
      answered = view;
      room.send({ kind: 'command', gameId: model.gameId!, command: agent.decide(view, 0) });
    });
    const off = model.subscribe(act);
    act();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rematch' })).toBeTruthy(), { timeout: 60_000 });
    off();
    const first = { gameId: model.gameId, armies: armies(model.view!) };
    expect(screen.getByRole('heading', { name: /Victory|Defeat|Draw/ })).toBeTruthy();
    click('Rematch');
    await waitFor(() => expect(model.view !== null && model.gameId !== first.gameId).toBe(true));
    expect(model.view!.phase).toBe('AssignOrders');
    expect(model.view!.round).toBe(1);
    expect(armies(model.view!)).toEqual(first.armies);
    expect(screen.queryByRole('button', { name: 'Rematch' })).toBeNull();
    // The same room and AI runner carry on; Main menu then ends them both.
    expect(sessions.length).toBe(1);
    esc();
    click('Main menu');
    click('Leave');
    expect(screen.getByRole('button', { name: 'Play against the computer' })).toBeTruthy();
    expect(ai.dispose).toHaveBeenCalled();
  }, 90_000);

  it('one per match: the turn draft against the computer, then the match', async () => {
    const { sessions } = start();
    click('Play against the computer');
    fireEvent.click(screen.getByRole('radio', { name: 'One per match' }));
    click('Continue');
    // Nothing can be picked before Begin draft.
    expect(document.querySelector('.draft-row [data-card-id="warden_halveth"] .card')!.getAttribute('title')).toBe('Press Begin draft to start picking.');
    click('Begin draft');
    await waitFor(() => expect(sessions[0]?.model.draft).not.toBeNull());
    const { model } = sessions[0]!;
    await waitFor(() => expect(draftTurn(model.draft!)).toBe(0));
    const pick = draftOptions(model.draft!, 0)[0]!;
    fireEvent.click(document.querySelector(`.draft-row [data-card-id="${pick}"] .card`)!);
    await waitFor(() => expect(model.draft === null || model.draft.taken.get(pick) === 0).toBe(true));
    // Cards the computer took are greyed with its name.
    await waitFor(() => expect(screen.getAllByText('Taken by Computer').length).toBeGreaterThan(0));
    // Your pick again, with one card taken from 300 points: there are points left, so Done drafting asks first.
    await waitFor(() => expect(model.draft !== null && draftTurn(model.draft) === 0).toBe(true));
    expect(pointsLeft(model.draft!, 0)).toBeGreaterThan(0);
    expect(draftOptions(model.draft!, 0).length).toBeGreaterThan(0);
    click('Done drafting');
    const ask = screen.getByRole('dialog', { name: 'Done drafting' });
    expect(ask.textContent).toMatch(/You still have \d+ points to spend/);
    // Esc closes the question, not the draft.
    esc();
    expect(screen.queryByRole('dialog', { name: 'Done drafting' })).toBeNull();
    expect(model.draft).not.toBeNull();
    click('Done drafting');
    const buttons = screen.getAllByRole('button', { name: 'Done drafting' });
    expect(buttons.length).toBe(2); // the bar's and the question's
    fireEvent.click(buttons.at(-1)!);
    await waitFor(() => expect(model.view?.phase).toBe('AssignOrders'));
    const [mine, theirs] = armies(model.view!);
    expect(mine).toEqual([pick]);
    expect(theirs!.length).toBeGreaterThan(0);
    expect(theirs).not.toContain(pick);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm orders' })).toBeTruthy());
  });

  it('saves the settings when the panel closes', () => {
    const { store } = start();
    click('Settings');
    fireEvent.click(screen.getByRole('radio', { name: '×2' }));
    click('Back');
    expect(JSON.parse(store.get(SETTINGS_KEY)!)).toMatchObject({ gameSpeed: 2 });
  });
});
