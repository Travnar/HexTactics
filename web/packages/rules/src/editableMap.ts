// Ported from src/Tactics.Rules/EditableMap.cs. A map being built: a mutable working copy of a Board's tiles, start
// zones and name, for the map builder. Every edit returns whether it changed anything, and bumps `revision` if it did.
// A hex is in at most one zone: setting its zone moves it. `snapshot` saves the map before a brush stroke and `undo`
// goes back to it, up to MAX_UNDO strokes. Nothing here checks that the map is playable (see mapProblems).
import { type Board, type Feature, type Shrine, type Terrain, type Tile, makeTile, tileEq } from './board';
import { MAX_HEIGHT } from './boardLoader';
import { MAX_PLAYERS } from './constants';
import { fromOffsetOddR, hex, hexAdd, hexEq, hexKey, neighbors, toOffsetOddR, type Hex } from './hex';
import { MAX_SIZE } from './mapValidator';
import { truncDiv } from './util';

export const MAX_UNDO = 50;
/** The smallest width and height `EditableMap.create` makes; the largest is MAX_SIZE. */
export const MIN_NEW_SIZE = 6;

type State = { tiles: Map<string, Tile>; zones: Hex[][]; revision: number };

function shift(tiles: ReadonlyMap<string, Tile>, zones: readonly (readonly Hex[])[], d: Hex): [Map<string, Tile>, Hex[][]] {
  const moved = new Map<string, Tile>();
  for (const t of tiles.values()) {
    const h = hexAdd(t.hex, d);
    moved.set(hexKey(h), { ...t, hex: h });
  }
  return [moved, zones.map((z) => z.map((h) => hexAdd(h, d)))];
}

export class EditableMap {
  private _tiles: Map<string, Tile>;
  private _zones: Hex[][];
  private readonly _undo: State[] = [];
  private _nextRevision = 0;
  private _revision = 0;

  name: string;

  private constructor(name: string, tiles: Map<string, Tile>, zones: Hex[][]) {
    this.name = name;
    this._tiles = tiles;
    this._zones = zones;
  }

  get tiles(): ReadonlyMap<string, Tile> {
    return this._tiles;
  }

  /** A number that changes with every edit and returns to an earlier value on undo, for "unsaved changes" checks. */
  get revision(): number {
    return this._revision;
  }

  get canUndo(): boolean {
    return this._undo.some((s) => s.revision !== this._revision);
  }

  /** A width x height map of flat ground (height 0) with no start zones. */
  static create(width: number, height: number, name = 'New map'): EditableMap {
    if (width < MIN_NEW_SIZE || width > MAX_SIZE) throw new RangeError(`Width must be ${MIN_NEW_SIZE} to ${MAX_SIZE}.`);
    if (height < MIN_NEW_SIZE || height > MAX_SIZE) throw new RangeError(`Height must be ${MIN_NEW_SIZE} to ${MAX_SIZE}.`);
    const tiles = new Map<string, Tile>();
    for (let row = 0; row < height; row++)
      for (let col = 0; col < width; col++) {
        const h = fromOffsetOddR(col, row);
        tiles.set(hexKey(h), makeTile(h, 0, 'Ground'));
      }
    return new EditableMap(name, tiles, []);
  }

  /** A working copy of `board` (zones keep their order, without repeats). */
  static fromBoard(board: Board): EditableMap {
    return new EditableMap(
      board.name,
      new Map(board.tiles),
      board.startZones.map((z) => {
        const seen = new Set<string>();
        return z.filter((h) => !seen.has(hexKey(h)) && seen.add(hexKey(h)));
      }),
    );
  }

  /** The map as a board, without trailing empty zones (an empty zone before a used one stays, for the validator to report). */
  toBoard(): Board {
    let count = 0;
    for (let i = this._zones.length - 1; i >= 0; i--)
      if (this._zones[i]!.length > 0) {
        count = i + 1;
        break;
      }
    return { name: this.name, tiles: new Map(this._tiles), startZones: this._zones.slice(0, count).map((z) => [...z]) };
  }

  /** The zone (0-based) holding `h`, or null. */
  zoneOf(h: Hex): number | null {
    for (let i = 0; i < this._zones.length; i++) if (this._zones[i]!.some((x) => hexEq(x, h))) return i;
    return null;
  }

  raise(h: Hex): boolean {
    return this.update(h, (t) => ({ ...t, height: Math.min(t.height + 1, MAX_HEIGHT) }));
  }

  lower(h: Hex): boolean {
    return this.update(h, (t) => ({ ...t, height: Math.max(t.height - 1, 0) }));
  }

  setTerrain(h: Hex, terrain: Terrain): boolean {
    return this.update(h, (t) => ({ ...t, terrain }));
  }

  /** Sets a hex's feature, even on a start zone hex (the validator then reports the zone). */
  setFeature(h: Hex, feature: Feature): boolean {
    return this.update(h, (t) => ({ ...t, feature }));
  }

  /** Sets a hex's shrine (or clears it with 'None'); the validator reports one on bad ground. */
  setShrine(h: Hex, shrine: Shrine): boolean {
    return this.update(h, (t) => ({ ...t, shrine, coffer: shrine === 'None' && t.coffer }));
  }

  /** Puts a sealed coffer on a hex (taking any shrine off it), or takes one away; the validator reports one on bad ground. */
  setCoffer(h: Hex, coffer: boolean): boolean {
    return this.update(h, (t) => ({ ...t, coffer, shrine: coffer ? 'None' : t.shrine }));
  }

  /** Adds a hex of flat ground (height 0) where there is none. */
  addHex(h: Hex): boolean {
    const key = hexKey(h);
    if (this._tiles.has(key)) return false;
    this._tiles.set(key, makeTile(h, 0, 'Ground'));
    this.changed();
    return true;
  }

  /** Removes a hex, and takes it out of its start zone. */
  removeHex(h: Hex): boolean {
    if (!this._tiles.delete(hexKey(h))) return false;
    for (const zone of this._zones) {
      const i = zone.findIndex((x) => hexEq(x, h));
      if (i >= 0) zone.splice(i, 1);
    }
    this.changed();
    return true;
  }

  /** Puts a hex in start zone `zone` (0-based), moving it out of any other, or with null in none. */
  setZone(h: Hex, zone: number | null): boolean {
    if (zone !== null && (zone < 0 || zone >= MAX_PLAYERS)) throw new RangeError(`Zones are 0 to ${MAX_PLAYERS - 1}.`);
    if (!this._tiles.has(hexKey(h)) || this.zoneOf(h) === zone) return false;
    for (const list of this._zones) {
      const i = list.findIndex((x) => hexEq(x, h));
      if (i >= 0) list.splice(i, 1);
    }
    if (zone !== null) {
      while (this._zones.length <= zone) this._zones.push([]);
      this._zones[zone]!.push(h);
    }
    this.changed();
    return true;
  }

  /** The hexes off the map next to it, where a hex can be added (holes included); the origin if the map is empty. */
  edgeHexes(): Hex[] {
    if (this._tiles.size === 0) return [hex(0, 0)];
    const edge = new Map<string, Hex>();
    for (const t of this._tiles.values())
      for (const n of neighbors(t.hex)) if (!this._tiles.has(hexKey(n))) edge.set(hexKey(n), n);
    return [...edge.values()];
  }

  /** Saves the map as it is now, before a brush stroke. A second snapshot with no edit in between is not kept twice. */
  snapshot(): void {
    const last = this._undo[this._undo.length - 1];
    if (last !== undefined && last.revision === this._revision) return;
    this._undo.push({ tiles: new Map(this._tiles), zones: this._zones.map((z) => [...z]), revision: this._revision });
    while (this._undo.length > MAX_UNDO) this._undo.shift();
  }

  /** Goes back to the last snapshot that differs from the map now. False if there is none. */
  undo(): boolean {
    for (let last = this._undo.pop(); last !== undefined; last = this._undo.pop()) {
      if (last.revision === this._revision) continue; // nothing was edited after this snapshot
      this._tiles = last.tiles;
      this._zones = last.zones;
      this._revision = last.revision;
      return true;
    }
    return false;
  }

  /**
   * Moves the map (and its undo history) so it starts at offset (0,0), as boardToJson writes it, and returns the axial
   * shift applied, so the map saved and the working copy keep the same coordinates. Not an edit.
   */
  rebase(): Hex {
    if (this._tiles.size === 0) return hex(0, 0);
    let minCol = Infinity;
    let minRow = Infinity;
    for (const t of this._tiles.values()) {
      const [col, row] = toOffsetOddR(t.hex);
      minCol = Math.min(minCol, col);
      minRow = Math.min(minRow, row);
    }
    minRow -= minRow & 1; // as the writer does: an even row shift is a pure translation
    const d = hex(0 - minCol + truncDiv(minRow, 2), 0 - minRow);
    if (d.q === 0 && d.r === 0) return d;
    [this._tiles, this._zones] = shift(this._tiles, this._zones, d);
    for (const s of this._undo) {
      const [tiles, zones] = shift(s.tiles, s.zones, d);
      s.tiles = tiles;
      s.zones = zones;
    }
    return d;
  }

  private update(h: Hex, edit: (t: Tile) => Tile): boolean {
    const key = hexKey(h);
    const t = this._tiles.get(key);
    if (t === undefined) return false;
    const next = edit(t);
    if (tileEq(next, t)) return false;
    this._tiles.set(key, next);
    this.changed();
    return true;
  }

  private changed(): void {
    this._revision = ++this._nextRevision;
  }
}
