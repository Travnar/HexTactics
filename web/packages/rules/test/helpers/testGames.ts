// Test helper (C# counterpart: tests/Tactics.Rules.Tests/TestGames.cs). Later tasks add the game builders here.
import { type Board, type Terrain, tile } from '../../src/board';
import { loadBoard } from '../../src/boardLoader';
import { loadArmies, loadCards } from '../../src/cardLoader';
import { fromOffsetOddR, hexKey, type Hex } from '../../src/hex';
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
