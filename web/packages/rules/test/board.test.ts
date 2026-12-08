import { describe, expect, it } from 'vitest';
import { hexKey, fromOffsetOddR } from '../src/hex';
import { tileAt } from '../src/board';
import { loadBoard } from '../src/boardLoader';
import { FormatException } from '../src/errors';
import { readData } from './helpers/testData';

const SMALL = `
{ "name": "Tiny",
  "heights": ["012", "3.4"],
  "terrain": ["GRW", "G.G"],
  "startZones": [ [[0,0]], [[2,1]] ] }
`;

describe('BoardTests', () => {
  it('Load_ParsesHeightsAndTerrain', () => {
    const b = loadBoard(SMALL);
    expect(b.name).toBe('Tiny');
    const t = tileAt(b, fromOffsetOddR(2, 1));
    expect(t).toBeDefined();
    expect(t!.height).toBe(4);
    expect(t!.terrain).toBe('Ground');
    const w = tileAt(b, fromOffsetOddR(2, 0));
    expect(w).toBeDefined();
    expect(w!.terrain).toBe('Water');
    expect(w!.height).toBe(2);
    expect(b.tiles.size).toBe(5);
  });

  it('Load_DotIsHole', () => {
    const b = loadBoard(SMALL);
    expect(tileAt(b, fromOffsetOddR(1, 1))).toBeUndefined();
  });

  it('Load_StartZonesAreIndexed', () => {
    const b = loadBoard(SMALL);
    expect(b.startZones.length).toBe(2);
    expect(b.startZones[1]).toEqual([fromOffsetOddR(2, 1)]);
  });

  it('Load_RejectsRaggedRows', () => {
    const json = SMALL.replace('"3.4"', '"3."');
    expect(() => loadBoard(json)).toThrow(FormatException);
  });

  it('Load_RejectsStartZoneOnHole', () => {
    const json = SMALL.replace('[[2,1]]', '[[1,1]]');
    expect(() => loadBoard(json)).toThrow(FormatException);
  });

  it('Load_RejectsHeightOutOfRange', () => {
    const json = SMALL.replace('"012"', '"019"');
    expect(() => loadBoard(json)).toThrow(FormatException);
  });

  it('RidgeMap_IsValid', () => {
    const b = loadBoard(readData('maps', 'ridge.json'));
    expect(b.tiles.size).toBe(16 * 12);
    for (const t of b.tiles.values()) {
      expect(t.height).toBeGreaterThanOrEqual(0);
      expect(t.height).toBeLessThanOrEqual(4);
    }
    expect(b.startZones.length).toBe(4);
    const all = new Set<string>();
    for (const zone of b.startZones) {
      expect(zone.length).toBeGreaterThanOrEqual(6);
      for (const h of zone) {
        expect(all.has(hexKey(h)), `zones overlap at ${hexKey(h)}`).toBe(false);
        all.add(hexKey(h));
        expect(b.tiles.get(hexKey(h))!.terrain).not.toBe('Water');
      }
    }
    expect([...b.tiles.values()].some((t) => t.height === 4)).toBe(true);
  });
});
