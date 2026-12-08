// The game data, bundled from the repo's data/ folder as text and parsed by the rules' own loaders.
import { type Army, type Board, type UnitCard, loadArmies, loadBoard, loadCards } from '@shackle/rules';
import armiesJson from '../../../../data/armies.json?raw';
import cardsJson from '../../../../data/cards.json?raw';
import emberfrostJson from '../../../../data/maps/emberfrost.json?raw';
import ridgeJson from '../../../../data/maps/ridge.json?raw';

export const MAP_IDS = ['ridge', 'emberfrost'] as const;
export type MapId = (typeof MAP_IDS)[number];

export type GameMap = { readonly id: MapId; readonly name: string; readonly board: Board };

export type GameData = {
  readonly cards: ReadonlyMap<string, UnitCard>;
  /** The preset armies. */
  readonly armies: ReadonlyMap<string, Army>;
  /** Every map, in `MAP_IDS` order. */
  readonly maps: readonly GameMap[];
};

const MAP_JSON: Record<MapId, string> = { ridge: ridgeJson, emberfrost: emberfrostJson };

let cached: GameData | null = null;

/** Parses the data once and returns the same objects after that. */
export function loadGameData(): GameData {
  if (cached === null) {
    const maps = MAP_IDS.map((id) => {
      const board = loadBoard(MAP_JSON[id]);
      return { id, name: board.name, board };
    });
    cached = { cards: loadCards(cardsJson), armies: loadArmies(armiesJson), maps };
  }
  return cached;
}

/** The map with this id. */
export function mapById(id: MapId): GameMap {
  return loadGameData().maps.find((m) => m.id === id)!;
}
