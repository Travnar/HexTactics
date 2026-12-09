// The game data, read from the repo's data/ folder with fs and parsed by the rules' own loaders (as the client does with
// ?raw imports). The map ids are the client's `MAP_IDS`.
import { readFileSync } from 'node:fs';
import { type Army, type Board, type UnitCard, loadArmies, loadBoard, loadCards } from '@shackle/rules';

export const MAP_IDS = ['ridge', 'emberfrost'] as const;
export type MapId = (typeof MAP_IDS)[number];

/** A map with its file's text, which the lobby keeps (`Lobby.boardJson`). */
export type GameMap = { readonly id: MapId; readonly name: string; readonly board: Board; readonly json: string };

export type GameData = {
  readonly cards: ReadonlyMap<string, UnitCard>;
  /** The preset armies. */
  readonly armies: ReadonlyMap<string, Army>;
  /** Every map, in `MAP_IDS` order. */
  readonly maps: readonly GameMap[];
};

const DATA = new URL('../../../../data/', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, DATA), 'utf8');

let cached: GameData | null = null;

/** Reads and parses the data once and returns the same objects after that. */
export function loadGameData(): GameData {
  if (cached === null) {
    const maps = MAP_IDS.map((id) => {
      const json = read(`maps/${id}.json`);
      const board = loadBoard(json);
      return { id, name: board.name, board, json };
    });
    cached = { cards: loadCards(read('cards.json')), armies: loadArmies(read('armies.json')), maps };
  }
  return cached;
}

/** The map with this id, or undefined for an unknown id. */
export function findMap(id: string): GameMap | undefined {
  return loadGameData().maps.find((m) => m.id === id);
}
