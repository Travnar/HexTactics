// Ported from src/Tactics.Rules/Board.cs.
import type { Hex } from './hex';
import { hexKey } from './hex';
import type { Shrine } from './diceModifier';

export type { Shrine };

export type Terrain = 'Ground' | 'Rock' | 'Water' | 'Lava' | 'Ice';

/** A piece standing on a hex and filling it: a tree, a boulder or a mountain peak. */
export type Feature = 'None' | 'Tree' | 'Boulder' | 'Mountain';

/** What a sealed coffer holds; `Unknown` is how every unopened coffer looks to the players. */
export type CofferFace = 'Unknown' | 'Ember' | 'Iron' | 'Wind' | 'Salve' | 'Snare';

/** A player seat, 0-based. Any count from 2 to MAX_PLAYERS. */
export type PlayerId = number;

export type TeamId = number;

/** One hex. `coffer` marks a sealed coffer (never on a shrine); its face is dealt per game. */
export type Tile = {
  readonly hex: Hex;
  readonly height: number;
  readonly terrain: Terrain;
  readonly feature: Feature;
  readonly shrine: Shrine;
  readonly coffer: boolean;
};

/** Builds a tile with the C# constructor's defaults. */
export function makeTile(
  hex: Hex,
  height: number,
  terrain: Terrain,
  feature: Feature = 'None',
  shrine: Shrine = 'None',
  coffer = false,
): Tile {
  return { hex, height, terrain, feature, shrine, coffer };
}

/** C# record struct equality. */
export function tileEq(a: Tile, b: Tile): boolean {
  return (
    a.hex.q === b.hex.q &&
    a.hex.r === b.hex.r &&
    a.height === b.height &&
    a.terrain === b.terrain &&
    a.feature === b.feature &&
    a.shrine === b.shrine &&
    a.coffer === b.coffer
  );
}

export type Board = {
  readonly name: string;
  /** Keyed by `hexKey`, in insertion order. */
  readonly tiles: ReadonlyMap<string, Tile>;
  /** Start zones by zone number. */
  readonly startZones: readonly (readonly Hex[])[];
};

export function tileAt(b: Board, h: Hex): Tile | undefined {
  return b.tiles.get(hexKey(h));
}

/** A copy of the board with one tile replaced. */
export function boardWith(b: Board, t: Tile): Board {
  return { name: b.name, tiles: new Map(b.tiles).set(hexKey(t.hex), t), startZones: b.startZones };
}
