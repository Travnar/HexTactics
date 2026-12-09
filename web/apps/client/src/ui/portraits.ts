// The cards' side of the portraits (table/portraits.ts): the app's one studio, given to every card through a context,
// and the hook a card uses to show its picture once it is made.
import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import { type UnitCard } from '@shackle/rules';
import { type PortraitStudio } from '../table/portraits';

/** The app's studio, for the cards to find; null (no portraits) outside the app. */
export const PortraitContext = createContext<PortraitStudio | null>(null);

/** The portrait of `card` in `owner`'s colour: null until it is made (and always without a studio or WebGL). */
export function usePortrait(card: UnitCard, owner: number): string | null {
  const studio = useContext(PortraitContext);
  const [url, setUrl] = useState<string | null>(() => studio?.cached(card.id, owner) ?? null);
  useEffect(() => {
    if (studio === null) return;
    const hit = studio.cached(card.id, owner);
    if (hit !== null) {
      setUrl(hit);
      return;
    }
    let live = true;
    void studio.portrait(card, owner).then((u) => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [studio, card.id, owner]);
  return url;
}
