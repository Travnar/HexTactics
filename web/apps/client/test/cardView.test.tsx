// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type GameState, assignOrders, viewFor } from '@shackle/rules';
import { allOrders, doCmd, three } from '../../../packages/rules/test/helpers/driver';
import { flat, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { loadGameData } from '../src/data';
import { OrderDraft } from '../src/match/orders';
import { CardTable } from '../src/ui/CardTable';
import { CardView } from '../src/ui/CardView';
import { OrderTray, placeOnCard } from '../src/ui/OrderTray';
import { previewLines } from '../src/ui/AttackPreview';
import { InitiativePanel } from '../src/ui/InitiativePanel';
import { DiceTray, type TrayState } from '../src/dice/diceTray';
import { tableLayout } from '../src/ui/layout';

afterEach(cleanup);

const card = (id: string) => loadGameData().cards.get(id)!;
const layout = tableLayout(1600, 900, 2);
const name = (p: number): string => (p === 0 ? 'You' : 'Computer');

/** Presses a coin, drags it to `to` and lets go there, as the mouse would. */
function drag(coin: Element, to: Element): void {
  fireEvent.pointerDown(coin, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(to, { pointerId: 1, clientX: 200, clientY: 300 });
  fireEvent.pointerUp(to, { button: 0, pointerId: 1, clientX: 200, clientY: 300 });
}

describe('CardView', () => {
  it('CardView shows name, stats and abilities from the card data', () => {
    const warden = card('warden_halveth');
    const { container } = render(
      <CardView card={warden} size="large" life={[5, 5]} wounds={0} figures={[1, 1]} markers={[]} active={false} fallen={false} />,
    );
    const text = container.textContent!;
    expect(text).toContain('Warden Halveth');
    expect(text).toContain('Unique Human Warden · Hero');
    expect(text).toContain(String(warden.points));
    const stat = (caption: string): string => container.querySelector(`[data-stat="${caption}"]`)!.textContent!;
    expect(stat('Life')).toContain('5/5');
    expect(stat('Move')).toContain(String(warden.move));
    expect(stat('Range')).toContain(String(warden.range));
    expect(stat('Atk')).toContain(String(warden.attack));
    expect(stat('Def')).toContain(String(warden.defense));
    for (const a of warden.abilities) {
      expect(text).toContain(a.name);
      expect(text).toContain(a.text);
    }
    expect(text).toContain(warden.faction);
    expect(text).toContain(`Climb ${warden.climb}`);
  });

  it('a squad card shows its figures, a hero its wounds, and fallen units say so', () => {
    const squad = card('gaol_sentinels');
    const { container, rerender } = render(
      <CardView card={squad} size="small" life={[2, squad.figureCount]} wounds={0} figures={[2, squad.figureCount]} markers={[]} active={false} fallen={false} />,
    );
    expect(container.querySelectorAll('.figure-dot')).toHaveLength(squad.figureCount);
    expect(container.querySelectorAll('.figure-dot.lost')).toHaveLength(squad.figureCount - 2);
    expect(container.textContent).not.toContain(squad.abilities[0]!.text); // a small card keeps to name and numbers
    const warden = card('warden_halveth');
    rerender(<CardView card={warden} size="small" life={[3, 5]} wounds={2} figures={[1, 1]} markers={[]} active={false} fallen={false} />);
    expect(container.querySelector('.wound-token')!.textContent).toBe('2');
    rerender(<CardView card={warden} size="small" life={[0, 5]} wounds={0} figures={[0, 1]} markers={[]} active={false} fallen dimmed="Out of play" />);
    expect(container.textContent).toContain('FALLEN');
    expect(container.querySelector('.card')!.getAttribute('title')).toBe('Out of play');
  });

  it('hovering a small card shows the large one after the delay, and a click pins it', () => {
    vi.useFakeTimers();
    try {
      const onPreview = vi.fn();
      const onPin = vi.fn();
      const { container } = render(
        <CardView card={card('warden_halveth')} size="small" life={[5, 5]} wounds={0} figures={[1, 1]} markers={[]}
          active={false} fallen={false} onPreview={onPreview} onPin={onPin} />,
      );
      const el = container.querySelector('.card')!;
      fireEvent.pointerEnter(el);
      vi.advanceTimersByTime(200);
      expect(onPreview).not.toHaveBeenCalled();
      vi.advanceTimersByTime(150);
      expect(onPreview).toHaveBeenLastCalledWith(true);
      fireEvent.pointerLeave(el);
      expect(onPreview).toHaveBeenLastCalledWith(false);
      fireEvent.click(el);
      expect(onPin).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('orders on the card table', () => {
  const start = (): GameState => viewFor(twoPlayer(1n, flat(14, 10)), 0);

  it('a dropped coin reaches the order draft', () => {
    const view = start();
    let latest = OrderDraft.empty(0);
    const confirmed = vi.fn();
    function Table() {
      const [draft, setDraft] = useState(latest);
      latest = draft;
      return (
        <div>
          <OrderTray draft={draft} round={view.round} enabled unitName={(id) => id} onChange={setDraft} onConfirm={confirmed} />
          <CardTable view={view} me={0} layout={layout} orders={draft} ordersOpen playerName={name} pinned={null} onPin={() => {}}
            onDropOrder={(slot, unitId) => setDraft((d) => d.placeOnUnit(view, slot, unitId))}
            onPickMarker={(slot) => setDraft((d) => d.pick(slot))} onMarkerOff={(slot) => setDraft((d) => d.remove(slot))} />
        </div>
      );
    }
    const { container, getByText } = render(<Table />);
    const getByLabelText = (label: string): Element => container.querySelector(`.order-tray [aria-label="${label}"]`)!;
    const cardOf = (unitId: string): Element => container.querySelector(`[data-unit-id="${unitId}"]`)!;
    const confirm = getByText('Confirm orders') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    drag(getByLabelText('Order II'), cardOf('0:chainspeaker_orra'));
    expect(latest.at(1)).toEqual({ unitId: '0:chainspeaker_orra', figureId: 2 });
    // The marker now lies face up on that card, and its coin in the tray is spent.
    expect([...cardOf('0:chainspeaker_orra').querySelectorAll('.coin')].map((c) => c.textContent)).toEqual(['II']);
    expect(getByLabelText('Order II').classList.contains('placed')).toBe(true);

    drag(getByLabelText('Order I'), cardOf('0:warden_halveth'));
    drag(getByLabelText('Order III'), cardOf('0:gaol_sentinels'));
    // Dropped where no card takes it (an enemy's card): nothing changes.
    drag(getByLabelText('Feint'), cardOf('1:kesh_brokenchain'));
    expect(latest.at(3)).toBeNull();
    drag(getByLabelText('Feint'), cardOf('0:gaol_sentinels'));
    expect(latest.complete).toBe(true);

    // A marker dragged off its card to nowhere comes off; dragged to another card, it moves there.
    const placed = cardOf('0:gaol_sentinels').querySelector('.coin[data-slot="2"]')!;
    drag(placed, document.body);
    expect(latest.at(2)).toBeNull();
    expect(confirm.disabled).toBe(true);
    drag(getByLabelText('Order III'), cardOf('0:warden_halveth'));
    expect(latest.at(2)).toEqual({ unitId: '0:warden_halveth', figureId: 1 });

    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(confirmed).toHaveBeenCalledOnce();
    expect(confirmed.mock.calls[0]![0].toCommand()).toEqual(
      assignOrders(0, ['0:warden_halveth', '0:chainspeaker_orra', '0:warden_halveth'], '0:gaol_sentinels'));
  });

  it('a click on a coin picks it up, and a click on your card then places it', () => {
    const view = start();
    let latest = OrderDraft.empty(0);
    function Table() {
      const [draft, setDraft] = useState(latest);
      latest = draft;
      return (
        <div>
          <OrderTray draft={draft} round={view.round} enabled unitName={(id) => id} onChange={setDraft} onConfirm={() => {}} />
          <CardTable view={view} me={0} layout={layout} orders={draft} ordersOpen playerName={name} pinned={null} onPin={() => {}}
            onUnitClick={(unitId) => setDraft((d) => d.placeOnUnit(view, d.picked ?? d.slots.indexOf(null), unitId))}
            onDropOrder={() => {}} onPickMarker={() => {}} onMarkerOff={() => {}} />
        </div>
      );
    }
    const { container } = render(<Table />);
    const coin = container.querySelector('.order-tray [aria-label="Order III"]')!;
    fireEvent.pointerDown(coin, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(coin, { button: 0, pointerId: 1, clientX: 11, clientY: 10 });
    expect(latest.picked).toBe(2);
    expect(coin.classList.contains('picked')).toBe(true);
    fireEvent.click(container.querySelector('[data-unit-id="0:gaol_sentinels"]')!);
    expect(latest.at(2)).toEqual({ unitId: '0:gaol_sentinels', figureId: 3 });
  });

  it('hidden markers show their back, not their number', () => {
    const marker = { face: 'II', state: 'faceDown' as const, slot: -1 };
    const { container } = render(
      <CardView card={card('kesh_brokenchain')} size="small" life={[5, 5]} wounds={0} figures={[1, 1]} markers={[marker]} active={false} fallen={false} />,
    );
    const coin = container.querySelector('.coin')!;
    expect(coin.classList.contains('back')).toBe(true);
    expect(coin.textContent).toBe('');
    cleanup();

    // A real round: both sides have ordered. Your own markers show their faces; the opponent's unrevealed ones only their backs.
    let s = twoPlayer(1n, flat(14, 10));
    [s] = doCmd(s, assignOrders(0, ['0:warden_halveth', '0:chainspeaker_orra', '0:gaol_sentinels'], '0:warden_halveth'));
    [s] = allOrders(s, null, three('kesh_brokenchain'));
    const view = viewFor(s, 0);
    expect(view.phase).toBe('Turns');
    const hidden = view.orders.get(1)!.filter((id) => id === '').length;
    expect(hidden).toBeGreaterThan(0);
    const table = render(
      <CardTable view={view} me={0} layout={layout} orders={null} ordersOpen={false} playerName={name} pinned={null} onPin={() => {}}
        onDropOrder={() => {}} onPickMarker={() => {}} onMarkerOff={() => {}} />,
    );
    const enemy = table.container.querySelector('[data-seat="1"]')!;
    const backs = enemy.querySelectorAll('.coin.back');
    expect(backs).toHaveLength(hidden);
    for (const b of backs) expect(b.textContent).toBe('');
    // Only revealed enemy orders show a face.
    const faces = [...enemy.querySelectorAll('.coin:not(.back)')].map((c) => c.textContent);
    expect(faces).toHaveLength(3 - hidden);
    const mine = [...table.container.querySelectorAll('[data-seat="0"] .coin')].map((c) => c.textContent).sort();
    expect(mine).toEqual(['F', 'I', 'II', 'III']);
  });

  it('markers on a destroyed figure still render on its unit’s card', () => {
    let view = start();
    const draft = OrderDraft.empty(0).placeOn(view, 3).placeOn(view, 4);
    // Both squad figures holding markers are gone from the view.
    const figures = new Map(view.figures);
    figures.delete(3);
    figures.delete(4);
    view = { ...view, figures };
    const { container } = render(
      <CardTable view={view} me={0} layout={layout} orders={draft} ordersOpen playerName={name} pinned={null} onPin={() => {}}
        onDropOrder={() => {}} onPickMarker={() => {}} onMarkerOff={() => {}} />,
    );
    const squad = container.querySelector('[data-unit-id="0:gaol_sentinels"]')!;
    expect([...squad.querySelectorAll('.coin')].map((c) => c.textContent)).toEqual(['I', 'II']);
  });
});

describe('review fixes', () => {
  const start = (): GameState => viewFor(twoPlayer(1n, flat(14, 10)), 0);

  /** The table with the tray, wired the way the match screen wires it; `onPin` and the draft are watched. */
  function harness(view: GameState, first: OrderDraft) {
    const state = { draft: first };
    const onPin = vi.fn();
    function Table() {
      const [draft, setDraft] = useState(first);
      state.draft = draft;
      return (
        <div>
          <OrderTray draft={draft} round={view.round} enabled unitName={(id) => id} onChange={setDraft} onConfirm={() => {}} />
          <CardTable view={view} me={0} layout={layout} orders={draft} ordersOpen playerName={name} pinned={null} onPin={onPin}
            onUnitClick={(unitId) => setDraft((d) => placeOnCard(d, view, unitId))}
            onDropOrder={(slot, unitId) => setDraft((d) => d.placeOnUnit(view, slot, unitId))}
            onPickMarker={(slot) => setDraft((d) => d.pick(slot))} onMarkerOff={(slot) => setDraft((d) => d.remove(slot))} />
        </div>
      );
    }
    return { state, onPin, ...render(<Table />) };
  }

  it('clicking a marker on a card picks it up, and neither pins the card nor places a coin', () => {
    const view = start();
    const { state, onPin, container } = harness(view, OrderDraft.empty(0).placeOn(view, 1).placeOn(view, 2));
    const coin = container.querySelector('[data-unit-id="0:warden_halveth"] .coin[data-slot="0"]')!;
    fireEvent.pointerDown(coin, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(coin, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    // The click a browser sends after the press goes to the card (the picked coin is already off it).
    fireEvent.click(container.querySelector('[data-unit-id="0:warden_halveth"]')!);
    expect(state.draft.picked).toBe(0);
    expect(state.draft.slots).toEqual([null, { unitId: '0:chainspeaker_orra', figureId: 2 }, null, null]);
    expect(onPin).not.toHaveBeenCalled();
  });

  it('a touch drag drops on the card under the finger, though its events stay on the coin', () => {
    const view = start();
    const { state, container } = harness(view, OrderDraft.empty(0));
    const card = container.querySelector('[data-unit-id="0:gaol_sentinels"]')!;
    const coin = container.querySelector('.order-tray [aria-label="Order II"]')!;
    // Touch captures the pointer: every event goes to the coin, and only the point says where the finger is.
    const at = vi.fn((x: number) => (x > 100 ? card : coin));
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: at });
    try {
      fireEvent.pointerDown(coin, { button: 0, pointerId: 1, clientX: 10, clientY: 10, pointerType: 'touch' });
      fireEvent.pointerMove(coin, { pointerId: 1, clientX: 200, clientY: 300, pointerType: 'touch' });
      expect(card.classList.contains('drop-hover')).toBe(true);
      fireEvent.pointerUp(coin, { button: 0, pointerId: 1, clientX: 200, clientY: 300, pointerType: 'touch' });
    } finally {
      delete (document as { elementFromPoint?: unknown }).elementFromPoint;
    }
    expect(state.draft.at(1)).toEqual({ unitId: '0:gaol_sentinels', figureId: 3 });
  });

  it('Esc or an unmount cancels a drag: the ghost goes and nothing is dropped', () => {
    const view = start();
    const { state, container, unmount } = harness(view, OrderDraft.empty(0));
    const card = container.querySelector('[data-unit-id="0:gaol_sentinels"]')!;
    const coin = container.querySelector('.order-tray [aria-label="Order I"]')!;
    fireEvent.pointerDown(coin, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(card, { pointerId: 1, clientX: 200, clientY: 300 });
    expect(document.querySelector('.coin.ghost')).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('.coin.ghost')).toBeNull();
    fireEvent.pointerUp(card, { button: 0, pointerId: 1, clientX: 200, clientY: 300 });
    expect(state.draft.at(0)).toBeNull();

    fireEvent.pointerDown(coin, { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(card, { pointerId: 2, clientX: 200, clientY: 300 });
    expect(document.querySelector('.coin.ghost')).not.toBeNull();
    unmount();
    expect(document.querySelector('.coin.ghost')).toBeNull();
    expect(card.classList.contains('drop-hover')).toBe(false);
  });

  it('a card taken away while its large card shows ends the preview', () => {
    vi.useFakeTimers();
    try {
      const onPreview = vi.fn();
      const { container, unmount } = render(
        <CardView card={card('warden_halveth')} size="small" life={[5, 5]} wounds={0} figures={[1, 1]} markers={[]}
          active={false} fallen={false} onPreview={onPreview} />,
      );
      fireEvent.pointerEnter(container.querySelector('.card')!);
      vi.advanceTimersByTime(400);
      expect(onPreview).toHaveBeenLastCalledWith(true);
      unmount();
      expect(onPreview).toHaveBeenLastCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('setBare shows only the stage, and the initiative panel lets go of it when it closes', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {}); // no WebGL in jsdom
    try {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const tray = new DiceTray(host, { frames: null });
      const panel = tray.element!;
      const title = panel.firstElementChild as HTMLElement;
      tray.setBare(true);
      expect(tray.isBare).toBe(true);
      expect(panel.style.boxShadow).toBe('none');
      expect(title.style.display).toBe('none');
      tray.setBare(false);
      expect(panel.style.boxShadow).not.toBe('none');
      expect(title.style.display).not.toBe('none');

      const fake = { setBare: vi.fn() };
      const state: TrayState = {
        visible: true, mode: 'initiative', title: 'Initiative', attackLine: '', defenseLine: '', result: null,
        rows: [], order: null, waiting: 'roll',
      };
      const r = render(<InitiativePanel state={state} rect={layout.initiative} tray={fake} onRoll={() => {}} onBegin={() => {}} />);
      expect(fake.setBare).toHaveBeenLastCalledWith(true);
      r.unmount();
      expect(fake.setBare).toHaveBeenLastCalledWith(false);
      tray.dispose();
      host.remove();
    } finally {
      error.mockRestore();
    }
  });

  it('never rounds a kill chance to a sure thing or to none', () => {
    const base = { attackerId: 1, targetId: 6, attackDice: 3, defenseDice: 2, expectedWounds: 1, modifiers: [] };
    const pct = (killChance: number): string => previewLines({ ...base, killChance }, 'a', 'b').odds.split(' · ')[1]!;
    expect(pct(1)).toBe('100% to destroy');
    expect(pct(0.997)).toBe('99% to destroy');
    expect(pct(0)).toBe('0% to destroy');
    expect(pct(0.002)).toBe('1% to destroy');
    expect(pct(0.5)).toBe('50% to destroy');
  });
});
