// Ported from src/Tactics.Ai/TurnDraftPicker.cs.
// The computer's pick in a turn draft. It sees only what any player sees: the cards still free, its own picks, its
// points and start zone left. It never passes while a card still fits, and leans toward costlier cards so it spends
// its points.
import { type DraftSession, type UnitCard, draftOptions, nextInt, rng } from '@shackle/rules';

/** C# `TurnDraftPicker.Choose`: a card id from `draftOptions`, weighted by points squared; null only when none fits. */
export function chooseDraftPick(s: DraftSession, seat: number, seed: bigint): string | null {
  const cards = s.cards;
  const options = draftOptions(s, seat);
  if (options.length === 0) return null;
  const weights = options.map((id) => {
    const p = (cards.get(id) as UnitCard).points;
    return p * p;
  });
  let [roll] = nextInt(rng(seed), weights.reduce((a, b) => a + b, 0));
  for (let i = 0; i < options.length; i++) {
    if (roll < (weights[i] as number)) return options[i] as string;
    roll -= weights[i] as number;
  }
  return options[options.length - 1] as string;
}
