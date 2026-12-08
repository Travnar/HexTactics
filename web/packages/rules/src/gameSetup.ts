// Ported from src/Tactics.Rules/GameSetup.cs.
import { type Board, type PlayerId } from './board';
import { MAX_PLAYERS, MIN_PLAYERS } from './constants';
import { dealCoffers } from './coffers';
import { ArgumentException } from './errors';
import { toward } from './facings';
import { type Figure, type PlayerSlot, type GameState, type Unit, figure } from './gameState';
import { type Hex, DIRECTIONS, hex, hexEq, hexKey, hexSub } from './hex';
import { DEFAULT_MATCH_RULES, type MatchRules, validateMatchRules } from './matchRules';
import { rng } from './rng';
import { type Army, type UnitCard, tryParseInt } from './unitCard';
import { roundHalfEven } from './util';

/**
 * The unit id for the `copy`-th unit (from 1) of a card in a seat's army: "0:gaol_sentinels", then "0:gaol_sentinels#2" for
 * a second copy of a common card, and so on.
 */
export const unitId = (seat: PlayerId, cardId: string, copy = 1): string =>
  copy <= 1 ? `${seat}:${cardId}` : `${seat}:${cardId}#${copy}`;

/** Which copy of its card a unit is: 2 for "0:gaol_sentinels#2", else 1. */
export function copyOf(id: string): number {
  const i = id.lastIndexOf('#');
  if (i < 0) return 1;
  return tryParseInt(id.slice(i + 1)) ?? 1;
}

/** The hex at the rounded mean of every tile's axial coordinates (halves to even): what figures face at the start. */
export function boardCenter(board: Board): Hex {
  const tiles = [...board.tiles.values()];
  const mean = (f: (h: Hex) => number): number => tiles.reduce((sum, t) => sum + f(t.hex), 0) / tiles.length;
  return hex(roundHalfEven(mean((h) => h.q)), roundHalfEven(mean((h) => h.r)));
}

/** `first`, then alternately clockwise and counter-clockwise by 1, 2 and 3 steps. */
function facingsOutward(first: number): number[] {
  const out = [first];
  for (let k = 1; k <= 3; k++) {
    out.push((first + 6 - k) % 6);
    if (k < 3) out.push((first + k) % 6);
  }
  return out;
}

const indexOfHex = (list: readonly Hex[], h: Hex): number => list.findIndex((x) => hexEq(x, h));

/**
 * Creates a new game. Figures are auto-deployed into each player's start zone in army card order, filling the zone's
 * hexes in list order. Figure ids start at 1.
 */
export function createGame(
  board: Board,
  cards: ReadonlyMap<string, UnitCard>,
  armies: ReadonlyMap<string, Army>,
  players: readonly PlayerSlot[],
  seed: bigint,
  rules: MatchRules = DEFAULT_MATCH_RULES,
): GameState {
  const bad = validateMatchRules(rules);
  if (bad !== null) throw new ArgumentException(bad);
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS)
    throw new ArgumentException(`A game needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players.`);
  for (let i = 0; i < players.length; i++)
    if (players[i]!.id !== i) throw new ArgumentException('Player ids must be 0..N-1 in order.');
  if (new Set(players.map((p) => p.team)).size < 2) throw new ArgumentException('A game needs at least two teams.');
  if (new Set(players.map((p) => p.startZone)).size !== players.length)
    throw new ArgumentException('Each player needs their own start zone.');

  const units = new Map<string, Unit>();
  const figures = new Map<number, Figure>();
  let nextId = 1;
  const center = boardCenter(board);
  const heightOfHex = (h: Hex): number => board.tiles.get(hexKey(h))!.height;
  for (const slot of players) {
    if (slot.startZone < 0 || slot.startZone >= board.startZones.length)
      throw new ArgumentException(`Board has no start zone ${slot.startZone}.`);
    const army = armies.get(slot.armyId);
    if (army === undefined) throw new ArgumentException(`Unknown army '${slot.armyId}'.`);
    const free: Hex[] = [...board.startZones[slot.startZone]!];
    const copies = new Map<string, number>();
    for (const cardId of army.cardIds) {
      const card = cards.get(cardId);
      if (card === undefined) throw new ArgumentException(`Unknown card '${cardId}'.`);
      const copy = (copies.get(cardId) ?? 0) + 1;
      copies.set(cardId, copy);
      const uid = unitId(slot.id, cardId, copy);
      const ids: number[] = [];
      for (let i = 0; i < card.figureCount; i++) {
        if (free.length === 0)
          throw new ArgumentException(`Start zone ${slot.startZone} is too small for army '${army.id}'.`);
        let head = free[0]!;
        let tail: Hex | null = null;
        let facing = toward(head, center);
        if (card.size === 2) {
          // A long base takes the first free zone hex where some facing, tried from "toward the center" outward, puts
          // the tail on a free zone hex of the same height directly behind it.
          let pick: { head: Hex; facing: number } | null = null;
          for (const h of free) {
            for (const f of facingsOutward(toward(h, center))) {
              const t = hexSub(h, DIRECTIONS[f]!);
              if (indexOfHex(free, t) >= 0 && heightOfHex(t) === heightOfHex(h)) {
                pick = { head: h, facing: f };
                break;
              }
            }
            if (pick !== null) break;
          }
          if (pick === null)
            throw new ArgumentException(`Start zone ${slot.startZone} has no level room for the long base of '${cardId}'.`);
          head = pick.head;
          facing = pick.facing;
          tail = hexSub(head, DIRECTIONS[facing]!);
          free.splice(indexOfHex(free, tail), 1);
        }
        free.splice(indexOfHex(free, head), 1);
        figures.set(nextId, figure(nextId, uid, head, 0, tail, facing));
        ids.push(nextId++);
      }
      // C# ImmutableDictionary.Add throws on a duplicate key; ids are unique per (seat, card, copy), so this cannot happen.
      units.set(uid, { id: uid, cardId, owner: slot.id, figureIds: ids });
    }
  }

  return {
    board,
    cards: new Map(cards),
    units,
    figures,
    round: 1,
    phase: 'AssignOrders',
    orders: new Map(),
    revealedCount: new Map(players.map((p) => [p.id, 0] as const)),
    players: [...players],
    turnOrder: players.map((p) => p.id),
    turnIndex: 0,
    current: null,
    rng: rng(seed),
    winningTeam: null,
    isDraw: false,
    rules,
    feints: new Map(),
    coffers: dealCoffers(board, seed),
  };
}
