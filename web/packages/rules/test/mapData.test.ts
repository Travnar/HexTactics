import { describe, expect, it } from 'vitest';
import { type Board, type Tile, makeTile, tileAt } from '../src/board';
import { MAX_HEIGHT, loadBoard } from '../src/boardLoader';
import { boardToJson } from '../src/boardWriter';
import { FormatException } from '../src/errors';
import { DIRECTIONS, fromOffsetOddR, hexAdd, hexKey, distance, toOffsetOddR, type Hex } from '../src/hex';
import { mapProblems } from '../src/mapValidator';
import { emberfrost, flat, ridge } from './helpers/testGames';
import { readData } from './helpers/testData';

const H = fromOffsetOddR;

const zonesJson = (...zones: [number, number][][]): string =>
  '[' + zones.map((z) => '[' + z.map((p) => `[${p[0]},${p[1]}]`).join(',') + ']').join(',') + ']';

const rowZone = (row: number, fromCol: number, count: number): [number, number][] =>
  Array.from({ length: count }, (_, i): [number, number] => [fromCol + i, row]);

/** An 8x6 flat ground map with zones on the top and bottom rows (4 hexes each). */
function map(opts: { terrain?: string[]; features?: string[]; zones?: string } = {}): string {
  const heights = Array(6).fill('00000000') as string[];
  const terrain = opts.terrain ?? (Array(6).fill('GGGGGGGG') as string[]);
  const rows = (r: string[]) => '[' + r.map((x) => `"${x}"`).join(',') + ']';
  const zones = opts.zones ?? zonesJson(rowZone(0, 0, 4), rowZone(5, 0, 4));
  const f = opts.features ? `, "features": ${rows(opts.features)}` : '';
  return `{ "name": "T", "heights": ${rows(heights)}, "terrain": ${rows(terrain)}${f}, "startZones": ${zones} }`;
}

function assertSameBoard(a: Board, b: Board): void {
  expect(b.name).toBe(a.name);
  expect(b.tiles.size).toBe(a.tiles.size);
  for (const [key, t] of a.tiles) {
    const other = b.tiles.get(key);
    expect(other, `missing ${key}`).toBeDefined();
    expect(other).toEqual(t);
  }
  expect(b.startZones.length).toBe(a.startZones.length);
  for (let i = 0; i < a.startZones.length; i++) expect(b.startZones[i]).toEqual(a.startZones[i]);
}

describe('MapDataTests', () => {
  it('Loader_ReadsLavaIceAndFeatures', () => {
    const terrain = ['GLIGGGGG', 'GGGGGGGG', 'GGGGGGGG', 'GGGGGGGG', 'GGGGGGGG', 'GGGGGGGG'];
    const features = ['........', 'TBM.....', '........', '........', '........', '........'];
    const b = loadBoard(map({ terrain, features }));
    expect(tileAt(b, H(1, 0))!.terrain).toBe('Lava');
    expect(tileAt(b, H(2, 0))!.terrain).toBe('Ice');
    expect(tileAt(b, H(0, 1))!.feature).toBe('Tree');
    expect(tileAt(b, H(1, 1))!.feature).toBe('Boulder');
    expect(tileAt(b, H(2, 1))!.feature).toBe('Mountain');
    expect(tileAt(b, H(3, 1))!.feature).toBe('None');
  });

  it('Loader_MissingFeatures_AllNone', () => {
    const b = ridge();
    for (const t of b.tiles.values()) expect(t.feature).toBe('None');
  });

  it('Loader_RejectsBadFeatureLetter', () => {
    const features = ['........', '...X....', '........', '........', '........', '........'];
    expect(() => loadBoard(map({ features }))).toThrow(FormatException);
  });

  it('Loader_AllowsHeight6_RejectsHeight7', () => {
    expect(MAX_HEIGHT).toBe(6);
    const six = '{ "heights": ["06"], "terrain": ["GG"], "startZones": [] }';
    const seven = '{ "heights": ["07"], "terrain": ["GG"], "startZones": [] }';
    expect(tileAt(loadBoard(six), H(1, 0))!.height).toBe(6);
    expect(() => loadBoard(seven)).toThrow(FormatException);
  });

  it('[web] bad map json', () => {
    expect(() => loadBoard('{')).toThrow(FormatException);
    expect(() => loadBoard('{')).toThrow(/^Map is not valid JSON: /);
    expect(() => loadBoard('{"rows":[]}')).toThrow(FormatException);
    expect(() => loadBoard('{"rows":[]}')).toThrow('Map has no heights.');
    expect(() => loadBoard('null')).toThrow('Empty map.');
    expect(() => loadBoard('{"heights":["0"]}')).toThrow('Map has no terrain.');
    expect(() => loadBoard('{"heights":[],"terrain":[]}')).toThrow(
      'heights and terrain must have the same non-zero number of rows.',
    );
    expect(() => loadBoard('{"heights":["0"],"terrain":["G"],"features":[]}')).toThrow(
      'features must have the same number of rows as heights.',
    );
    expect(() => loadBoard('{"heights":["0"],"terrain":["G"],"shrines":[]}')).toThrow(
      'shrines must have the same number of rows as heights.',
    );
    expect(() => loadBoard('{"heights":["0","0"],"terrain":["G",null]}')).toThrow('Row 1 is missing.');
    expect(() => loadBoard('{"heights":["00","0"],"terrain":["GG","G"]}')).toThrow('Row 1 has the wrong length.');
    expect(() => loadBoard('{"heights":["7"],"terrain":["G"]}')).toThrow("Bad height '7' at (0,0).");
    expect(() => loadBoard('{"heights":["0"],"terrain":["X"]}')).toThrow("Bad terrain 'X' at (0,0).");
    expect(() => loadBoard('{"heights":["0"],"terrain":["G"],"shrines":["Z"]}')).toThrow("Bad shrine 'Z' at (0,0).");
    expect(() => loadBoard('{"heights":["0"],"terrain":["G"],"startZones":[[[0]]]}')).toThrow(
      'Start zone entries must be [col,row].',
    );
    expect(() => loadBoard('{"heights":["0"],"terrain":["G"],"startZones":[[[3,3]]]}')).toThrow(
      'Start zone hex (3,3) is not on the board.',
    );
    // wrong JSON shapes are reported as bad JSON, not as a TypeError
    expect(() => loadBoard('{"heights":5,"terrain":["G"]}')).toThrow(/^Map is not valid JSON: /);
    expect(() => loadBoard('[]')).toThrow(/^Map is not valid JSON: /);
    expect(loadBoard('{"heights":["0"],"terrain":["G"]}').name).toBe('Unnamed');
  });

  it('Writer_RoundTrips_Chainridge', () => {
    const a = ridge();
    const json = boardToJson(a);
    expect(json).not.toContain('features');
    assertSameBoard(a, loadBoard(json));
  });

  it('Writer_RoundTrips_WithHolesAndFeatures', () => {
    const src = `
    { "name": "Holes \\"and\\" features",
      "heights": ["0.3456", "12.4.0", "0000.."],
      "terrain": ["G.LIWR", "GI.G.G", "LGWR.."],
      "features": ["..T...", "B...M.", "......"],
      "startZones": [ [[0,0],[0,1]], [[5,1],[3,2]] ] }
    `;
    const a = loadBoard(src);
    const json = boardToJson(a);
    expect(json).toContain('"features"');
    expect(json.replaceAll(' ', '')).toContain('[[0,0],[0,1]]');
    assertSameBoard(a, loadBoard(json));
    expect(boardToJson(loadBoard(json))).toBe(json);
  });

  it('[web] boardToJson round-trips both maps', () => {
    for (const a of [ridge(), emberfrost()]) {
      const json = boardToJson(a);
      const back = loadBoard(json);
      assertSameBoard(a, back);
      expect(boardToJson(back)).toBe(json);
    }
    // the bundled files load unchanged and the writer's output is stable on them
    expect(loadBoard(readData('maps', 'emberfrost.json')).name).toBe('Emberfrost Pass');
  });

  it('Validator_Chainridge_NoProblems', () => {
    expect(mapProblems(ridge())).toEqual([]);
  });

  it('Emberfrost_IsValid_FourZonesOfTwelve', () => {
    const b = emberfrost();
    expect(b.name).toBe('Emberfrost Pass');
    expect(mapProblems(b)).toEqual([]);

    const offsets = [...b.tiles.values()].map((t) => toOffsetOddR(t.hex));
    const width = Math.max(...offsets.map((o) => o[0])) + 1;
    const height = Math.max(...offsets.map((o) => o[1])) + 1;
    expect(width).toBeGreaterThanOrEqual(18);
    expect(width).toBeLessThanOrEqual(22);
    expect(height).toBeGreaterThanOrEqual(14);
    expect(height).toBeLessThanOrEqual(16);

    expect(b.startZones.length).toBe(4);
    for (const z of b.startZones) expect(new Set(z.map(hexKey)).size).toBe(12);
    // one zone near each corner: north-west, south-east, north-east, south-west
    const corners: [number, number][] = [
      [0, 0],
      [width - 1, height - 1],
      [width - 1, 0],
      [0, height - 1],
    ];
    for (let i = 0; i < 4; i++) {
      const corner = H(corners[i]![0], corners[i]![1]);
      const nearest = Math.min(...b.startZones[i]!.map((h) => distance(h, corner)));
      expect(nearest, `zone ${i + 1} is not at its corner`).toBeLessThanOrEqual(1);
    }

    const tiles = [...b.tiles.values()];
    expect(tiles.some((t) => t.terrain === 'Lava')).toBe(true);
    expect(tiles.some((t) => t.terrain === 'Ice')).toBe(true);
    expect(tiles.some((t) => t.terrain === 'Water')).toBe(true);
    expect(tiles.filter((t) => t.feature === 'Tree').length).toBeGreaterThanOrEqual(3);
    expect(tiles.filter((t) => t.feature === 'Boulder').length).toBeGreaterThanOrEqual(2);
    expect(tiles.filter((t) => t.feature === 'Mountain').length).toBeGreaterThanOrEqual(2);
    expect(tiles.some((t) => t.height === 6)).toBe(true);
    expect(tiles.some((t) => t.height === 5 && t.feature === 'None')).toBe(true); // spine high ground you can stand on

    // A Climb 1 figure can walk from zone 1 to zone 2 without setting foot on lava or water: the lava channel (rows
    // 6-8) has three crossings, the ground causeways at columns 2-3 and 16-17 and the saddle over the spine (columns
    // 6-13), and no one of them is the only way across.
    const west = (h: Hex) => within(h, 2, 3);
    const saddle = (h: Hex) => within(h, 6, 13);
    const east = (h: Hex) => within(h, 16, 17);
    expect(zoneTwoReachable(b, () => false), "zone 2 can't be reached from zone 1").toBe(true);
    expect(zoneTwoReachable(b, west), "zone 2 can't be reached with the west crossing blocked").toBe(true);
    expect(zoneTwoReachable(b, east), "zone 2 can't be reached with the east crossing blocked").toBe(true);
    // each causeway alone is enough, even with the saddle blocked too
    expect(zoneTwoReachable(b, (h) => west(h) || saddle(h)), "the east crossing alone doesn't join zones 1 and 2").toBe(true);
    expect(zoneTwoReachable(b, (h) => east(h) || saddle(h)), "the west crossing alone doesn't join zones 1 and 2").toBe(true);
    // and these are all the crossings: blocking the three cuts zone 2 off
    expect(zoneTwoReachable(b, (h) => west(h) || saddle(h) || east(h)), 'a crossing other than the three is open').toBe(false);
    // the causeway hexes are ground, between lava
    for (const [c, r] of [[2, 6], [3, 6], [2, 7], [2, 8], [3, 8], [16, 6], [17, 6], [16, 7], [16, 8], [17, 8]] as const)
      expect(b.tiles.get(hexKey(H(c, r)))!.terrain).toBe('Ground');
  });

  /** Whether the hex is in rows 6-8 (the lava channel) and columns from-to. */
  function within(h: Hex, from: number, to: number): boolean {
    const [col, row] = toOffsetOddR(h);
    return row >= 6 && row <= 8 && col >= from && col <= to;
  }

  /** Whether a Climb 1 figure can walk from start zone 1 to start zone 2 without stepping on lava, water, a piece or a blocked hex. */
  function zoneTwoReachable(b: Board, blocked: (h: Hex) => boolean): boolean {
    const walkable = (h: Hex): boolean => {
      const t = b.tiles.get(hexKey(h));
      return !blocked(h) && t !== undefined && t.feature === 'None' && t.terrain !== 'Lava' && t.terrain !== 'Water';
    };
    const seen = new Set<string>(b.startZones[0]!.map(hexKey));
    const queue: Hex[] = [...b.startZones[0]!];
    const seenList = new Set(seen);
    for (let i = 0; i < queue.length; i++) {
      const h = queue[i]!;
      for (const d of DIRECTIONS) {
        const n = hexAdd(h, d);
        if (walkable(n) && b.tiles.get(hexKey(n))!.height - b.tiles.get(hexKey(h))!.height <= 1 && !seenList.has(hexKey(n))) {
          seenList.add(hexKey(n));
          queue.push(n);
        }
      }
    }
    return b.startZones[1]!.some((h) => seenList.has(hexKey(h)));
  }

  it('Validator_OneZone_Problem', () => {
    const b = loadBoard(map({ zones: zonesJson(rowZone(0, 0, 4)) }));
    expect(mapProblems(b)).toEqual(['Map needs at least 2 start zones.']);
  });

  it('Validator_SmallZone_Problem', () => {
    const b = loadBoard(map({ zones: zonesJson(rowZone(0, 0, 4), rowZone(5, 0, 3)) }));
    expect(mapProblems(b)).toEqual(['Start zone 2 has only 3 hexes; it needs at least 4.']);
  });

  it('Validator_ZoneOnLava_Problem', () => {
    const terrain = ['GGGGGGGG', 'GGGGGGGG', 'GGGGGGGG', 'GGGGGGGG', 'GGGGGGGG', 'GLGGGGGG'];
    const b = loadBoard(map({ terrain }));
    expect(mapProblems(b)).toEqual(['Start zone 2 includes water, lava or a tree, boulder or mountain peak.']);
  });

  it('Validator_ZoneOnFeature_Problem', () => {
    const features = ['..T.....', '........', '........', '........', '........', '........'];
    const b = loadBoard(map({ features }));
    expect(mapProblems(b)).toEqual(['Start zone 1 includes water, lava or a tree, boulder or mountain peak.']);
  });

  it('Validator_Overlap_Problem', () => {
    const b = loadBoard(map({ zones: zonesJson(rowZone(0, 0, 4), rowZone(5, 0, 4), rowZone(0, 3, 4)) }));
    expect(mapProblems(b)).toEqual(['Start zones 1 and 3 overlap.']);
  });

  it('Validator_Disconnected_Problem', () => {
    const features = ['........', '........', 'BBBBBBBB', '........', '........', '........'];
    const b = loadBoard(map({ features }));
    expect(mapProblems(b)).toEqual(["Start zones 1 and 2 aren't connected."]);
  });

  it('Validator_TooLarge_Problem', () => {
    const b = flat(25, 6);
    expect(mapProblems(b)).toEqual(['Map is larger than 24×24.']);
    expect(mapProblems(flat(24, 24))).toEqual([]);
  });

  it('Validator_BlockedFirstZone_NoSpuriousConnectionProblems', () => {
    const features = ['BBBB....', '........', '........', '........', '........', '........'];
    const zones = zonesJson(rowZone(0, 0, 4), rowZone(5, 0, 4), rowZone(3, 0, 4));
    const b = loadBoard(map({ features, zones }));
    expect(mapProblems(b)).toEqual(['Start zone 1 includes water, lava or a tree, boulder or mountain peak.']);

    const walled = ['BBBB....', '........', '........', '........', 'BBBBBBBB', '........'];
    const b2 = loadBoard(map({ features: walled, zones }));
    expect(mapProblems(b2)).toEqual([
      'Start zone 1 includes water, lava or a tree, boulder or mountain peak.',
      "Start zones 2 and 3 aren't connected.",
    ]);
  });

  it('Writer_RoundTrips_OffsetBoard', () => {
    // Offset cols -2..1, rows -3..0: negative coordinates, odd top row, one hole, one feature.
    const tiles = new Map<string, Tile>();
    for (let row = -3; row <= 0; row++)
      for (let col = -2; col <= 1; col++) {
        if (col === 0 && row === -2) continue; // hole
        const h = H(col, row);
        const feature = col === 1 && row === -1 ? 'Boulder' : 'None';
        const terrain = col === -2 && row === 0 ? 'Ice' : 'Ground';
        tiles.set(hexKey(h), makeTile(h, (col + row + 10) % 7, terrain, feature));
      }
    const zone = [H(-2, -3), H(-1, -3), H(0, -3), H(1, -3)];
    const original: Board = { name: 'Offset', tiles, startZones: [zone] };

    const json = boardToJson(original);
    const loaded = loadBoard(json);

    const first = original.startZones[0]![0]!;
    const moved = loaded.startZones[0]![0]!;
    const d = { q: moved.q - first.q, r: moved.r - first.r };
    expect(d).not.toEqual({ q: 0, r: 0 }); // coordinates are normalized, not preserved

    expect(loaded.tiles.size).toBe(original.tiles.size);
    for (const t of original.tiles.values()) {
      const other = tileAt(loaded, hexAdd(t.hex, d));
      expect(other, `missing ${hexKey(hexAdd(t.hex, d))}`).toBeDefined();
      expect(other).toEqual({ ...t, hex: hexAdd(t.hex, d) });
    }
    expect(loaded.startZones.length).toBe(1);
    expect(loaded.startZones[0]).toEqual(zone.map((h) => hexAdd(h, d)));

    // Odd top row: the writer keeps one blank row on top.
    expect(json).toContain('"...."');
    expect(boardToJson(loaded)).toBe(json);
  });
});
