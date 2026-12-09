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

/**
 * Starts following a press on a coin showing `face` for order `slot`. Call from the coin's pointerdown. The pointerup
 * lands on the element under the pointer (the ghost lets pointer events through), which is where the coin drops.
 */
export function startCoinDrag(e: PointerEvent, slot: number, face: string, handlers: CoinDrag = {}): void {
  if (e.button !== 0) return;
  e.preventDefault(); // no text selection while dragging
  e.stopPropagation();
  const doc = (e.currentTarget instanceof Node ? e.currentTarget.ownerDocument : null) ?? document;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moved = false;
  let ghost: HTMLElement | null = null;
  let hover: Element | null = null;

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
    doc.removeEventListener('pointercancel', cancel);
    ghost?.remove();
    ghost = null;
    setHover(null);
  };
  const move = (m: PointerEvent): void => {
    if (!moved && !far(m)) return;
    moved = true;
    place(m);
    setHover(targetAt(m.target));
  };
  const up = (u: PointerEvent): void => {
    if (!moved && far(u)) moved = true;
    end();
    if (!moved) {
      handlers.onClick?.();
      return;
    }
    // The click a drop would also make on a card must not pick or pin it.
    // A browser sends that click right after the pointerup, in the same task; anything later is a real click.
    const stop = (): void => doc.removeEventListener('click', swallow, { capture: true });
    const swallow = (c: Event): void => {
      stop();
      if (c.target instanceof Element && c.target.closest('.card') !== null) { c.stopPropagation(); c.preventDefault(); }
    };
    doc.addEventListener('click', swallow, { capture: true });
    setTimeout(stop, 0);
    const target = targetAt(u.target);
    if (target !== null) targets.get(target)!(slot);
    else handlers.onMiss?.();
  };
  const cancel = (): void => end();
  doc.addEventListener('pointermove', move);
  doc.addEventListener('pointerup', up);
  doc.addEventListener('pointercancel', cancel);
}
