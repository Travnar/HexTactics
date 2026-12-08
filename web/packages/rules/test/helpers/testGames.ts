// Test helper (C# counterpart: tests/Tactics.Rules.Tests/TestGames.cs).
import { type Board, type Terrain, tile } from '../../src/board';
import { loadBoard } from '../../src/boardLoader';
import { loadArmies, loadCards } from '../../src/cardLoader';
import { createGame } from '../../src/gameSetup';
import type { Figure, GameState, PlayerSlot } from '../../src/gameState';
import { directionOf } from '../../src/facings';
import { fromOffsetOddR, hexKey, type Hex } from '../../src/hex';
import { tailFor } from '../../src/movement';
import { toward } from '../../src/facings';
import type { PlayerId } from '../../src/board';
import { readData } from './testData';

export const cards = () => loadCards(readData('cards.json'));
export const armies = () => loadArmies(readData('armies.json'));

export function ridge(): Board {
  return loadBoard(readData('maps', 'ridge.json'));
}

export function emberfrost(): Board {
  return loadBoard(readData('maps', 'emberfrost.json'));
}

/** A flat board of the given size (odd-r offsets) with heights from an optional function. */
export function flat(
  width: number,
  height: number,
  zones = 2,
  heightAt?: (c: number, r: number) => number,
  terrainAt?: (c: number, r: number) => Terrain,
): Board {
  const tiles = new Map<string, ReturnType<typeof tile>>();
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++) {
      const h = fromOffsetOddR(c, r);
      tiles.set(hexKey(h), tile(h, heightAt?.(c, r) ?? 0, terrainAt?.(c, r) ?? 'Ground'));
    }
  // zones: one full row each, spread evenly from the top row to the bottom row
  const zs: Hex[][] = [];
  for (let z = 0; z < zones; z++) {
    const row = zones === 1 ? 0 : Math.trunc((z * (height - 1)) / (zones - 1));
    const list: Hex[] = [];
    for (let c = 0; c < width; c++) list.push(fromOffsetOddR(c, row));
    zs.push(list);
  }
  return { name: 'Test', tiles, startZones: zs };
}

export const P = (i: number): PlayerId => i;

/** Free-for-all slots: seat i is team i, plays the given army and starts in zone i. */
export const slots = (...armyIds: string[]): PlayerSlot[] =>
  armyIds.map((a, i) => ({ id: P(i), team: i, armyId: a, startZone: i }));

export const twoPlayer = (seed = 1n, board?: Board): GameState =>
  createGame(board ?? ridge(), cards(), armies(), slots('ironbound', 'unfettered'), seed);

const withFigure = (s: GameState, id: number, f: Figure): GameState => ({ ...s, figures: new Map(s.figures).set(id, f) });

/** Moves a figure to a hex directly (test setup only). `place(s, id, col, row)` takes odd-r offsets. */
export function place(s: GameState, figureId: number, hexOrCol: Hex | number, row?: number): GameState {
  const h = typeof hexOrCol === 'number' ? fromOffsetOddR(hexOrCol, row!) : hexOrCol;
  return withFigure(s, figureId, { ...s.figures.get(figureId)!, hex: h });
}

/** Removes all figures except the listed ones (the rest of the map keeps its insertion order). */
export const only = (s: GameState, ...keep: number[]): GameState => ({
  ...s,
  figures: new Map([...s.figures].filter(([id]) => keep.includes(id))),
});

/** Turns a figure to `facing`; a large figure's tail swings to stay behind it (test setup only). */
export function face(s: GameState, figureId: number, facing: number): GameState {
  const f = s.figures.get(figureId)!;
  return withFigure(s, figureId, { ...f, facing, tail: f.tail !== null ? tailFor(f.hex, facing) : null });
}

/** Turns a figure to the direction nearest `at` (test setup only). */
export const faceToward = (s: GameState, figureId: number, at: Hex): GameState =>
  face(s, figureId, toward(s.figures.get(figureId)!.hex, at));

/** Puts a figure on `head` with its tail on `tail`, facing from tail to head (C# `LargeFigureTestExtensions.WithTail`). */
export function withTail(s: GameState, figureId: number, head: Hex, tail: Hex): GameState {
  return withFigure(s, figureId, { ...s.figures.get(figureId)!, hex: head, tail, facing: directionOf(tail, head)! });
}

/** The index-th figure of a unit. */
export const fig = (s: GameState, unitId: string, index = 0): Figure =>
  s.figures.get(s.units.get(unitId)!.figureIds[index]!)!;
