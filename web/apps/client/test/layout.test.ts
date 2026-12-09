import { describe, expect, it } from 'vitest';
import { preferredTrayHeight } from '../src/dice/diceTray';
import { type Rect, tableLayout } from '../src/ui/layout';

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

const inside = (inner: Rect, outer: Rect): boolean =>
  inner.left >= outer.left && inner.top >= outer.top
  && inner.left + inner.width <= outer.left + outer.width && inner.top + inner.height <= outer.top + outer.height;

const SIZES: readonly [number, number][] = [[1600, 900], [1280, 720]];

describe('tableLayout', () => {
  it('layout at 1600×900 and 1280×720 has no overlapping rectangles', () => {
    for (const [w, h] of SIZES) {
      for (const seats of [2, 3, 4]) {
        const l = tableLayout(w, h, seats);
        const named: [string, Rect][] = [
          ['hud', l.hud], ['banner', l.banner], ['yourRow', l.yourRow], ['orderTray', l.orderTray], ['dice', l.dice],
          ['log', l.log], ['largeCard', l.largeCard], ...l.others.map((r, i): [string, Rect] => [`others${i}`, r]),
        ];
        expect(l.others).toHaveLength(seats - 1);
        const screen = { left: 0, top: 0, width: w, height: h };
        for (const [name, r] of named) {
          expect(r.width, `${w}×${h} ${seats} seats: ${name} width`).toBeGreaterThan(0);
          expect(r.height, `${w}×${h} ${seats} seats: ${name} height`).toBeGreaterThan(0);
          expect(inside(r, screen), `${w}×${h} ${seats} seats: ${name} on screen`).toBe(true);
        }
        for (let i = 0; i < named.length; i++)
          for (let j = i + 1; j < named.length; j++) {
            const [a, ra] = named[i]!;
            const [b, rb] = named[j]!;
            expect(overlaps(ra, rb), `${w}×${h} ${seats} seats: ${a} overlaps ${b}`).toBe(false);
          }
        // The dice tray and the modal panels sit on the open table, clear of every card and the HUD.
        for (const [name, r] of [['dice', l.dice], ['attack', l.attack], ['initiative', l.initiative]] as const)
          expect(inside(r, l.board), `${w}×${h} ${seats} seats: ${name} on the open table`).toBe(true);
        for (const [name, r] of named.filter(([n]) => n !== 'dice' && n !== 'banner'))
          expect(overlaps(r, l.board), `${w}×${h} ${seats} seats: board overlaps ${name}`).toBe(false);
      }
    }
  });

  it('is pure and gives the dice tray the height it asks for', () => {
    const a = tableLayout(1600, 900, 2);
    expect(tableLayout(1600, 900, 2)).toEqual(a);
    expect(a.dice.height).toBeGreaterThanOrEqual(preferredTrayHeight(a.dice.width));
  });

  it('your cards are larger than the other players’ cards', () => {
    for (const [w, h] of SIZES) {
      const l = tableLayout(w, h, 4);
      expect(l.cards.yours).toBeGreaterThan(l.cards.others);
      expect(l.yourRow.top + l.yourRow.height).toBe(h - 12); // along the bottom
      for (const r of l.others) expect(r.left).toBeGreaterThan(l.yourRow.left + l.yourRow.width); // down the right side
    }
  });
});
