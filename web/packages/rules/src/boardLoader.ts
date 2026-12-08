// Ported from src/Tactics.Rules/BoardLoader.cs. Loads a map from JSON. Rows are "odd-r" offset rows; "heights" holds
// digits 0-6 ('.' = hole), "terrain" holds G/R/W/L/I, the optional "features" holds ./T/B/M, the optional "shrines"
// holds ./E/I/W/C (none, Ember, Iron, Wind, a sealed coffer), "startZones" is a list of zones of [col,row] pairs.
import { type Board, type Feature, type Shrine, type Terrain, type Tile, makeTile } from './board';
import { FormatException } from './errors';
import { fromOffsetOddR, hexKey, type Hex } from './hex';

export const MAX_HEIGHT = 6;

/** A sealed coffer's letter in the "shrines" rows. */
export const COFFER_LETTER = 'C';

const TERRAIN_BY_LETTER: Record<string, Terrain> = { G: 'Ground', R: 'Rock', W: 'Water', L: 'Lava', I: 'Ice' };
const LETTER_BY_TERRAIN: Record<Terrain, string> = { Ground: 'G', Rock: 'R', Water: 'W', Lava: 'L', Ice: 'I' };
const FEATURE_BY_LETTER: Record<string, Feature> = { '.': 'None', T: 'Tree', B: 'Boulder', M: 'Mountain' };
const LETTER_BY_FEATURE: Record<Feature, string> = { None: '.', Tree: 'T', Boulder: 'B', Mountain: 'M' };
const SHRINE_BY_LETTER: Record<string, Shrine> = { '.': 'None', E: 'Ember', I: 'Iron', W: 'Wind' };
const LETTER_BY_SHRINE: Record<Shrine, string> = { None: '.', Ember: 'E', Iron: 'I', Wind: 'W' };

function lookup<T>(table: Record<string, T>, c: string): T | null {
  return Object.prototype.hasOwnProperty.call(table, c) ? (table[c] as T) : null;
}

export const terrainFromLetter = (c: string): Terrain | null => lookup(TERRAIN_BY_LETTER, c);
export const terrainLetter = (t: Terrain): string => LETTER_BY_TERRAIN[t];
export const featureFromLetter = (c: string): Feature | null => lookup(FEATURE_BY_LETTER, c);
export const featureLetter = (f: Feature): string => LETTER_BY_FEATURE[f];
export const shrineFromLetter = (c: string): Shrine | null => lookup(SHRINE_BY_LETTER, c);
export const shrineLetter = (s: Shrine): string => LETTER_BY_SHRINE[s];

/** The C# JsonException path: the JSON text is not a map of the expected shape. */
function badJson(detail: string): never {
  throw new FormatException(`Map is not valid JSON: ${detail}`);
}

/** A list of strings (null entries allowed, as in C#), or null when the property is absent or null. */
function stringList(v: unknown, key: string): (string | null)[] | null {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v)) badJson(`The JSON value for "${key}" could not be converted to a list of strings.`);
  for (const s of v) if (s !== null && typeof s !== 'string') badJson(`The JSON value in "${key}" is not a string.`);
  return v as (string | null)[];
}

function isInt32(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= -2147483648 && n <= 2147483647;
}

type Pair = number[] | null;

function zoneList(v: unknown): (Pair[] | null)[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) badJson('The JSON value for "startZones" could not be converted to a list of zones.');
  return v.map((zone: unknown) => {
    if (zone === null) return null;
    if (!Array.isArray(zone)) badJson('A start zone must be a list of [col,row] pairs.');
    return zone.map((pair: unknown): Pair => {
      if (pair === null) return null;
      if (!Array.isArray(pair) || !pair.every(isInt32)) badJson('A start zone entry must be a list of integers.');
      return pair as number[];
    });
  });
}

export function loadBoard(json: string): Board {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    throw new FormatException(`Map is not valid JSON: ${(e as Error).message}`);
  }
  if (raw === null) throw new FormatException('Empty map.');
  if (typeof raw !== 'object' || Array.isArray(raw)) badJson('The JSON value could not be converted to a map.');
  const dto = raw as Record<string, unknown>;
  if (dto.name !== undefined && dto.name !== null && typeof dto.name !== 'string')
    badJson('The JSON value for "name" could not be converted to System.String.');
  const name = (dto.name as string | null | undefined) ?? null;
  const heights = stringList(dto.heights, 'heights');
  const terrain = stringList(dto.terrain, 'terrain');
  const features = stringList(dto.features, 'features');
  const shrines = stringList(dto.shrines, 'shrines');
  const startZones = zoneList(dto.startZones);

  if (heights === null) throw new FormatException('Map has no heights.');
  if (terrain === null) throw new FormatException('Map has no terrain.');
  if (heights.length === 0 || heights.length !== terrain.length)
    throw new FormatException('heights and terrain must have the same non-zero number of rows.');
  if (features !== null && features.length !== heights.length)
    throw new FormatException('features must have the same number of rows as heights.');
  if (shrines !== null && shrines.length !== heights.length)
    throw new FormatException('shrines must have the same number of rows as heights.');
  // C# throws a NullReferenceException here when the first heights row is null; a FormatException is clearer.
  if (heights[0] === null) throw new FormatException('Row 0 is missing.');
  const width = heights[0]!.length;

  const tiles = new Map<string, Tile>();
  for (let row = 0; row < heights.length; row++) {
    const hr = heights[row]!;
    const tr = terrain[row];
    const fr = features === null ? null : features[row];
    const sr = shrines === null ? null : shrines[row];
    if (hr === null || tr === null || (features !== null && fr === null) || (shrines !== null && sr === null))
      throw new FormatException(`Row ${row} is missing.`);
    if (hr.length !== width || tr!.length !== width || (fr != null && fr.length !== width) || (sr != null && sr.length !== width))
      throw new FormatException(`Row ${row} has the wrong length.`);
    for (let col = 0; col < width; col++) {
      const hc = hr[col]!;
      if (hc === '.') continue;
      if (hc < '0' || hc > String.fromCharCode(48 + MAX_HEIGHT)) throw new FormatException(`Bad height '${hc}' at (${col},${row}).`);
      const tc = tr![col]!;
      const t = terrainFromLetter(tc);
      if (t === null) throw new FormatException(`Bad terrain '${tc}' at (${col},${row}).`);
      let f: Feature = 'None';
      if (fr != null) {
        const fc = fr[col]!;
        const parsed = featureFromLetter(fc);
        if (parsed === null) throw new FormatException(`Bad feature '${fc}' at (${col},${row}).`);
        f = parsed;
      }
      let sh: Shrine = 'None';
      let coffer = false;
      if (sr != null) {
        const sc = sr[col]!;
        coffer = sc === COFFER_LETTER;
        if (!coffer) {
          const parsed = shrineFromLetter(sc);
          if (parsed === null) throw new FormatException(`Bad shrine '${sc}' at (${col},${row}).`);
          sh = parsed;
        }
      }
      const h = fromOffsetOddR(col, row);
      tiles.set(hexKey(h), makeTile(h, hc.charCodeAt(0) - 48, t, f, sh, coffer));
    }
  }

  const zones: Hex[][] = [];
  for (const zone of startZones) {
    const list: Hex[] = [];
    for (const pair of zone ?? []) {
      if (pair === null || pair.length !== 2) throw new FormatException('Start zone entries must be [col,row].');
      const h = fromOffsetOddR(pair[0]!, pair[1]!);
      if (!tiles.has(hexKey(h))) throw new FormatException(`Start zone hex (${pair[0]},${pair[1]}) is not on the board.`);
      list.push(h);
    }
    zones.push(list);
  }

  return { name: name ?? 'Unnamed', tiles, startZones: zones };
}
