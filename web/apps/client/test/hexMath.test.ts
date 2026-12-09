import { describe, expect, it } from 'vitest';
import { type Board, type Tile, hex, hexKey, makeTile } from '@shackle/rules';
import { mapById } from '../src/data';
import {
  HEX_SIZE, LEVEL_HEIGHT, columnLayers, hexToWorld, pickHex, pickHexHit, stableHash, topY, worldToHex,
} from '../src/table/hexMath';

function board(tiles: readonly Tile[]): Board {
  return { name: 'test', tiles: new Map(tiles.map((t) => [hexKey(t.hex), t])), startZones: [] };
}

describe('hexMath', () => {
  it('hexToWorld/worldToHex round-trip every hex of ridge and emberfrost', () => {
    for (const id of ['ridge', 'emberfrost'] as const) {
      const b = mapById(id).board;
      expect(b.tiles.size).toBeGreaterThan(100);
      for (const t of b.tiles.values()) {
        const w = hexToWorld(t.hex);
        expect(worldToHex(w.x, w.z)).toEqual(t.hex);
        // Anywhere well inside the hex maps back to it too.
        expect(worldToHex(w.x + 0.4 * HEX_SIZE, w.z - 0.3 * HEX_SIZE)).toEqual(t.hex);
      }
    }
  });

  it('lays hexes out pointy-top as Godot BoardView.Center does', () => {
    expect(hexToWorld(hex(1, 0)).x).toBeCloseTo(Math.sqrt(3));
    expect(hexToWorld(hex(1, 0)).z).toBeCloseTo(0);
    expect(hexToWorld(hex(0, 1)).x).toBeCloseTo(Math.sqrt(3) / 2);
    expect(hexToWorld(hex(0, 1)).z).toBeCloseTo(1.5);
  });

  it('columnLayers(3) has three seams', () => {
    expect(columnLayers(3)).toEqual([LEVEL_HEIGHT, 2 * LEVEL_HEIGHT, 3 * LEVEL_HEIGHT]);
    expect(columnLayers(0)).toEqual([]);
    // A height-3 column is four layers tall: its top is above the last seam.
    expect(topY(makeTile(hex(0, 0), 3, 'Ground'))).toBe(4 * LEVEL_HEIGHT);
  });

  it('pickHex returns the taller column when two are in line', () => {
    const tall = makeTile(hex(0, 0), 4, 'Rock');
    const short = makeTile(hex(1, 0), 0, 'Ground');
    const b = board([tall, short]);
    const shortTop = { x: hexToWorld(short.hex).x, y: topY(short), z: 0 };
    // From the tall column's side, aimed at the short top: the ray meets the tall column's side first.
    const from = { x: -6, y: 6, z: 0 };
    const ray = { origin: from, direction: { x: shortTop.x - from.x, y: shortTop.y - from.y, z: shortTop.z - from.z } };
    expect(pickHex(b, ray)).toEqual(tall.hex);
    // From the other side the short top is hit first.
    const back = { x: 8, y: 6, z: 0 };
    const ray2 = { origin: back, direction: { x: shortTop.x - back.x, y: shortTop.y - back.y, z: 0 } };
    expect(pickHex(b, ray2)).toEqual(short.hex);
  });

  it('pickHexHit gives the distance along the ray to where it enters the column', () => {
    const t = makeTile(hex(1, 1), 2, 'Ground');
    const b = board([t]);
    const c = hexToWorld(t.hex);
    const hit = pickHexHit(b, { origin: { x: c.x, y: topY(t) + 5, z: c.z }, direction: { x: 0, y: -1, z: 0 } });
    expect(hit?.hex).toEqual(t.hex);
    expect(hit?.distance).toBeCloseTo(5);
  });

  it('pickHex is null for a ray that misses every column', () => {
    const b = board([makeTile(hex(0, 0), 1, 'Ground')]);
    expect(pickHex(b, { origin: { x: 0, y: 10, z: 0 }, direction: { x: 1, y: 0, z: 0 } })).toBeNull();
    expect(pickHex(b, { origin: { x: 5, y: 10, z: 5 }, direction: { x: 0, y: -1, z: 0 } })).toBeNull();
  });

  it('stableHash matches the C# StableHash', () => {
    // uint x = (uint)(q*73856093) ^ (uint)(r*19349663); x ^= x>>13; x *= 0x5bd1e995; x ^= x>>15;
    expect(stableHash(hex(0, 0))).toBe(0);
    let x = (3 * 73856093) ^ (-2 * 19349663);
    x >>>= 0;
    x ^= x >>> 13;
    x = Math.imul(x, 0x5bd1e995) >>> 0;
    x ^= x >>> 15;
    expect(stableHash(hex(3, -2))).toBe(x >>> 0);
  });
});
