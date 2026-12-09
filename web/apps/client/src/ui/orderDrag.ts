// Dragging order coins with Pointer Events (Godot OrderDrag.cs): a coin from the order tray, or one of your markers
// already on a card, follows the pointer as a ghost coin and is dropped on whatever card under the pointer takes orders.
// Cards that take orders register themselves (registerDropTarget). A press that barely moves is a click instead, so a
// coin can also be picked up and then placed by clicking a card. No HTML5 drag-and-drop: the ghost is ours to draw.

/** How far, in CSS pixels, the pointer may wander before a press becomes a drag. */
const CLICK_SLOP = 4;
/** The ghost coin's diameter under the pointer. */
const GHOST_SIZE = 44;

const targets = new WeakMap<Element, (slot: number) => void>();

/** Makes `el` take dropped markers: `onDrop` gets the marker's slot. Returns the unregister. */
export function registerDropTarget(el: Element, onDrop: (slot: number) => void): () => void {
  targets.set(el, onDrop);
  return () => {
    if (targets.get(el) === onDrop) targets.delete(el);
  };
}

/** The registered drop target at or above `node`, if any. */
function targetAt(node: EventTarget | null): Element | null {
  for (let n = node instanceof Element ? node : null; n !== null; n = n.parentElement) if (targets.has(n)) return n;
  return null;
}

export type CoinDrag = {
  /** The press didn't move: a click (pick the coin up). */
  readonly onClick?: () => void;
  /** Dragged and let go where nothing takes it (a marker dragged off its card comes off). */
  readonly onMiss?: () => void;
};

/** Stops the click a browser sends right after a pointerup, if it lands on a card; later clicks pass. */
function swallowNextCardClick(doc: Document): void {
  const stop = (): void => doc.removeEventListener('click', swallow, { capture: true });
  const swallow = (c: Event): void => {
    stop();
    if (c.target instanceof Element && c.target.closest('.card') !== null) { c.stopPropagation(); c.preventDefault(); }
  };
  doc.addEventListener('click', swallow, { capture: true });
  setTimeout(stop, 0);
}

/** Cancels the drag in progress, if any (the caller is going away, or Esc). */
let cancelActive: (() => void) | null = null;

/** Drops the drag in progress without dropping its coin anywhere: the ghost goes, and nothing changes. */
export function cancelCoinDrag(): void {
  cancelActive?.();
}

/**
 * Starts following a press on a coin showing `face` for order `slot`. Call from the coin's pointerdown. The pointer is
 * captured by the coin (touch captures it anyway), so where it is over is read from the point, not the event's target:
 * the card under the pointer when it is let go takes the coin. Esc cancels the drag.
 */
export function startCoinDrag(e: PointerEvent, slot: number, face: string, handlers: CoinDrag = {}): void {
  if (e.button !== 0) return;
  cancelCoinDrag();
  e.preventDefault(); // no text selection while dragging
  e.stopPropagation();
  const origin = e.currentTarget instanceof Element ? e.currentTarget : null;
  /** A press on a marker lying on a card: the click that follows it lands on that card. */
  const onCard = origin?.closest('.card') != null;
  const doc = origin?.ownerDocument ?? document;
  const pointerId = e.pointerId;
  try {
    origin?.setPointerCapture?.(pointerId);
  } catch {
    // A pointer the browser doesn't know (a synthetic event): the document listeners still follow it.
  }
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moved = false;
  let ghost: HTMLElement | null = null;
  let hover: Element | null = null;

  /** The element under the pointer: the point decides, since a captured pointer's events all go to the coin. */
  const under = (ev: PointerEvent): EventTarget | null =>
    typeof doc.elementFromPoint === 'function' ? doc.elementFromPoint(ev.clientX, ev.clientY) : ev.target;
  const setHover = (el: Element | null): void => {
    if (el === hover) return;
    hover?.classList.remove('drop-hover');
    hover = el;
    hover?.classList.add('drop-hover');
  };
  const far = (m: PointerEvent): boolean => Math.hypot(m.clientX - x0, m.clientY - y0) >= CLICK_SLOP;
  const place = (m: PointerEvent): void => {
    if (ghost === null) {
      ghost = doc.createElement('div');
      ghost.className = 'coin ghost';
      ghost.textContent = face;
      ghost.setAttribute('aria-hidden', 'true');
      Object.assign(ghost.style, { position: 'fixed', width: `${GHOST_SIZE}px`, height: `${GHOST_SIZE}px`, pointerEvents: 'none', zIndex: '1000' });
      doc.body.appendChild(ghost);
    }
    ghost.style.left = `${m.clientX - GHOST_SIZE / 2}px`;
    ghost.style.top = `${m.clientY - GHOST_SIZE / 2}px`;
  };
  const end = (): void => {
    doc.removeEventListener('pointermove', move);
    doc.removeEventListener('pointerup', up);
    doc.removeEventListener('pointercancel', end);
    doc.removeEventListener('keydown', key);
    try {
      if (origin?.hasPointerCapture?.(pointerId)) origin.releasePointerCapture(pointerId);
    } catch {
      // already released
    }
    ghost?.remove();
    ghost = null;
    setHover(null);
    if (cancelActive === end) cancelActive = null;
  };
  const key = (k: KeyboardEvent): void => {
    if (k.key !== 'Escape') return;
    k.preventDefault(); // Esc dropped the drag; it undoes nothing else
    end();
  };
  const move = (m: PointerEvent): void => {
    if (m.pointerId !== pointerId) return;
    if (!moved && !far(m)) return;
    moved = true;
    place(m);
    setHover(targetAt(under(m)));
  };
  const up = (u: PointerEvent): void => {
    if (u.pointerId !== pointerId) return;
    if (!moved && far(u)) moved = true;
    const target = moved ? targetAt(under(u)) : null;
    end();
    // The click that follows a press on a card's marker must not pin or place on that card: the press already did its
    // work (picked the coin up, or moved it). A browser sends that click right after the pointerup, in the same task;
    // anything later is a real click. A press in the tray is followed by a click on the tray, which does nothing.
    if (onCard) swallowNextCardClick(doc);
    if (!moved) handlers.onClick?.();
    else if (target !== null) targets.get(target)!(slot);
    else handlers.onMiss?.();
  };
  doc.addEventListener('pointermove', move);
  doc.addEventListener('pointerup', up);
  doc.addEventListener('pointercancel', end);
  doc.addEventListener('keydown', key);
  cancelActive = end;
}
