// Ported from src/Tactics.Ai/ArmyDrafter.cs.
// Picks an army for a computer player under a point budget. It sees only the card list, the budget and its own
// start-zone size, never another player's draft.
import { type DraftStyle, type UnitCard, cardHexes, nextInt, rng } from '@shackle/rules';

/** Armies costing at least this percentage of the best cost found are candidates. */
export const SPEND_PERCENT = 85;

/** Random armies built per draft. Enough to find near-full armies with any card list size. */
export const TRIES = 400;

/** C# `StringComparer.Ordinal`: UTF-16 code unit order. */
const ordinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * C# `ArmyDrafter.Choose`. Builds `TRIES` random armies with the seeded RNG. Each one adds a random card that still fits
 * (budget, start zone, and a unique card only once; a common card may come again, unless `style` allows nothing to
 * repeat) until none does. Keeps the distinct armies costing at least `SPEND_PERCENT`% of the best one, and picks one of
 * those. Returns card ids in card-id order (repeats side by side), or an empty list when no card fits.
 */
export function chooseArmy(
  cards: ReadonlyMap<string, UnitCard>,
  budget: number,
  zoneSize: number,
  seed: bigint,
  style: DraftStyle = 'Copies',
): readonly string[] {
  const ids = [...cards.keys()].sort(ordinal);
  let r = rng(seed);
  const armies: { ids: string[]; cost: number }[] = [];
  const seen = new Set<string>();
  for (let t = 0; t < TRIES; t++) {
    const pick: string[] = [];
    let cost = 0;
    let figures = 0;
    for (;;) {
      const options = ids.filter((id) => {
        const c = cards.get(id) as UnitCard;
        return cost + c.points <= budget && figures + cardHexes(c) <= zoneSize
          && !((c.unique || style !== 'Copies') && pick.includes(id));
      });
      if (options.length === 0) break;
      let i: number;
      [i, r] = nextInt(r, options.length);
      const card = cards.get(options[i] as string) as UnitCard;
      pick.push(card.id);
      cost += card.points;
      figures += cardHexes(card);
    }
    if (pick.length === 0) continue;
    pick.sort(ordinal);
    const key = pick.join(',');
    if (!seen.has(key)) {
      seen.add(key);
      armies.push({ ids: pick, cost });
    }
  }
  if (armies.length === 0) return [];

  const best = armies.reduce((m, a) => Math.max(m, a.cost), armies[0]!.cost);
  const candidates = armies.filter((a) => a.cost * 100 >= best * SPEND_PERCENT);
  const [index] = nextInt(r, candidates.length);
  return candidates[index as number]!.ids;
}
