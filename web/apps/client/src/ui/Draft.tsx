// The draft screen (Godot DraftPanel.cs). A bar on top searches and filters the cards with the rules' `findCards`; the
// cards lie in one row that scrolls sideways; clicking one adds it (a unique card already taken comes back out; a
// common card adds another copy). Your army lies along the bottom with a ✕ on each card, beside the totals, the reason
// the army isn't legal yet (the rules' `validateDraft`), the presets, Clear and Start, which only a legal army enables.
// A dropdown picks the map. The computer seats draft their own armies (the room asks the AI); they never see yours.
//
// One per match is the turn draft against the computer: before Begin draft the map can still change and nothing can be
// picked; then the pick order, whose pick it is, the cards others took (greyed, with their name), and your picks as
// your army, which are final. Done drafting stops picking (asking first if points are left).
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  type Army, type CardSort, type DraftSession, type MatchRules, type UnitCard, type UnitKind,
  draftCost, draftFigures, draftOptions, draftTurn, findCards, hasPassed, picksOf, pointsLeft, validateDraft, zoneLeft,
} from '@shackle/rules';
import { soundBank } from '../audio/soundBank';
import { type GameMap, type MapId } from '../data';
import { PortraitCardView } from './CardView';
import { CARD_ASPECT } from './layout';
import { Confirm } from './Modal';
import { seatCss } from './names';

/** The cost limits the "Up to" chip cycles through; null is no limit. */
const COST_STEPS: readonly (number | null)[] = [null, 60, 80, 100, 150];
const SORTS: readonly CardSort[] = ['Cost', 'Name', 'Faction', 'Life'];
/** The draft row's cards are as wide as its height allows, within these; the army's cards are this wide. */
const MIN_CARD_WIDTH = 130, FULL_CARD_WIDTH = 280, ARMY_CARD_WIDTH = 96;
const CARD_GAP = 14;

/** The turn draft (one per match), when that is the draft style. */
export type TurnDraft = {
  /** Null before Begin draft. */
  readonly session: DraftSession | null;
  readonly mySeat: number;
  readonly seatName: (seat: number) => string;
  /** Why the room refused your pick, or a room error. */
  readonly problem: string | null;
  readonly onBegin: () => void;
  readonly onPick: (cardId: string) => void;
  readonly onPass: () => void;
};

export type DraftProps = {
  readonly cards: ReadonlyMap<string, UnitCard>;
  readonly armies: ReadonlyMap<string, Army>;
  readonly maps: readonly GameMap[];
  readonly mapId: MapId;
  readonly onMap: (id: MapId) => void;
  readonly rules: MatchRules;
  /** Your start zone's size on the chosen map. */
  readonly zoneSize: number;
  /** Your army so far (drafting on your own), in card-list order. */
  readonly picks: readonly string[];
  readonly onPicks: (ids: readonly string[]) => void;
  readonly onStart: (ids: readonly string[]) => void;
  /** Set under one per match. */
  readonly turn: TurnDraft | null;
  readonly onBack: () => void;
  /** Online, drafting your own army: Start says this instead ("Use this army"). */
  readonly startLabel?: string;
  /** Online: the map is the lobby's, and can't be changed here. */
  readonly mapLocked?: boolean;
};

/** `counts` as card ids in card-list order (the order figures deploy in). */
function ordered(cards: ReadonlyMap<string, UnitCard>, counts: ReadonlyMap<string, number>): string[] {
  return [...cards.keys()].flatMap((id) => Array<string>(counts.get(id) ?? 0).fill(id));
}

function countsOf(ids: readonly string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}

const toggled = <T,>(set: ReadonlySet<T>, v: T): Set<T> => {
  const next = new Set(set);
  if (!next.delete(v)) next.add(v);
  return next;
};

function useWindowHeight(): number {
  const [h, setH] = useState(window.innerHeight);
  useEffect(() => {
    const on = (): void => setH(window.innerHeight);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return h;
}

/** A card's own counters for the draft: full life, every figure standing. */
function fresh(card: UnitCard): { life: [number, number]; figures: [number, number] } {
  return card.kind === 'Squad'
    ? { life: [card.figureCount, card.figureCount], figures: [card.figureCount, card.figureCount] }
    : { life: [card.life, card.life], figures: [1, 1] };
}

export function Draft(props: DraftProps) {
  const { cards, rules, zoneSize, turn } = props;
  const [text, setText] = useState('');
  const [factions, setFactions] = useState<ReadonlySet<string>>(new Set());
  const [kinds, setKinds] = useState<ReadonlySet<UnitKind>>(new Set());
  const [ranged, setRanged] = useState(false);
  const [special, setSpecial] = useState(false);
  const [flying, setFlying] = useState(false);
  const [costStep, setCostStep] = useState(0);
  const [sort, setSort] = useState<CardSort>('Cost');
  const [askPass, setAskPass] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const height = useWindowHeight();

  // Esc closes the Done drafting question first (marked handled, so the app doesn't also leave the draft).
  useEffect(() => {
    if (!askPass) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setAskPass(false);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [askPass]);

  const session = turn?.session ?? null;
  const mySeat = turn?.mySeat ?? 0;
  const picks = turn !== null ? (session === null ? [] : [...picksOf(session, mySeat)]) : props.picks;
  const counts = countsOf(picks);
  const found = findCards(cards, { text, factions, kinds, ranged, special, flying, maxCost: COST_STEPS[costStep], sort });
  const allFactions = [...new Set([...cards.values()].map((c) => c.faction))].sort((a, b) => a.localeCompare(b));
  // The row's cards fill the height left between the bar and the army band.
  const cardWidth = Math.round(Math.min(FULL_CARD_WIDTH, Math.max(MIN_CARD_WIDTH, (height - 400) / CARD_ASPECT)));

  /** Turn mode: why a card can't be picked (null when it can, or it's already yours); not your turn isn't a reason. */
  const turnWhy = (card: UnitCard): string | null => {
    if (session === null) return 'Press Begin draft to start picking.';
    const by = session.taken.get(card.id);
    if (by !== undefined) return by === mySeat ? null : `Taken by ${turn!.seatName(by)}.`;
    if (hasPassed(session, mySeat)) return 'You\'re done drafting.';
    if (!draftOptions(session, mySeat).includes(card.id)) return `${card.name} doesn't fit your points or start zone.`;
    return null;
  };
  /** Why `card` can't join the army now (over the budget, or the start zone is full), or null. */
  const whyNotAdd = (card: UnitCard): string | null => {
    if (turn !== null) return turnWhy(card);
    if (card.unique && (counts.get(card.id) ?? 0) > 0) return null;
    return validateDraft(cards, [...picks, card.id], rules.armyPoints, zoneSize, rules.draftStyle);
  };

  const setPicks = (next: Map<string, number>): void => props.onPicks(ordered(cards, next));
  const clickCard = (card: UnitCard): void => {
    if (turn !== null) {
      if (session !== null && draftTurn(session) === mySeat && !counts.has(card.id) && turnWhy(card) === null) {
        soundBank.play('click');
        turn.onPick(card.id);
      }
      return;
    }
    const n = counts.get(card.id) ?? 0;
    const next = new Map(counts);
    if (card.unique && n > 0) next.delete(card.id);
    else if (whyNotAdd(card) === null) next.set(card.id, n + 1);
    else return;
    soundBank.play('click');
    setPicks(next);
  };
  const takeOut = (id: string): void => {
    const next = new Map(counts);
    const n = (next.get(id) ?? 0) - 1;
    if (n > 0) next.set(id, n); else next.delete(id);
    setPicks(next);
  };
  const clearFilters = (): void => {
    setText(''); setFactions(new Set()); setKinds(new Set()); setRanged(false); setSpecial(false); setFlying(false); setCostStep(0);
  };
  const scroll = (direction: number): void => row.current?.scrollBy({ left: direction * (cardWidth + CARD_GAP), behavior: 'smooth' });

  const reason = turn === null ? validateDraft(cards, picks, rules.armyPoints, zoneSize, rules.draftStyle) : null;
  const myTurn = session !== null && draftTurn(session) === mySeat;
  const startDisabled = turn === null ? reason !== null : session !== null && (!myTurn || picks.length === 0);
  const startText = turn === null ? (props.startLabel ?? 'Start') : session === null ? 'Begin draft' : 'Done drafting';
  const onStartPressed = (): void => {
    if (turn === null) { props.onStart(picks); return; }
    if (session === null) { turn.onBegin(); return; }
    if (!myTurn) return;
    if (pointsLeft(session, mySeat) > 0 && draftOptions(session, mySeat).length > 0) { setAskPass(true); return; }
    turn.onPass();
  };

  const chip = (label: string, on: boolean, onClick: () => void, title?: string) => (
    <button type="button" class={`button chip${on ? ' chosen' : ''}`} aria-pressed={on} title={title} onClick={onClick}>{label}</button>
  );

  return (
    <div class="draft-screen">
      <div class="draft-bar">
        <input class="search" type="search" placeholder="Search name, ability, kin…" aria-label="Search cards" value={text}
          onInput={(e) => setText((e.target as HTMLInputElement).value)} />
        {chip('All', factions.size === 0, () => setFactions(new Set()))}
        {allFactions.map((f) => chip(f, factions.has(f), () => setFactions(toggled(factions, f))))}
        <span class="bar-gap" />
        {chip('Heroes', kinds.has('Hero'), () => setKinds(toggled(kinds, 'Hero')))}
        {chip('Squads', kinds.has('Squad'), () => setKinds(toggled(kinds, 'Squad')))}
        <span class="bar-gap" />
        {chip('Ranged', ranged, () => setRanged(!ranged))}
        {chip('Special attack', special, () => setSpecial(!special))}
        {chip('Flying', flying, () => setFlying(!flying))}
        <span class="bar-gap" />
        {chip(COST_STEPS[costStep] === null ? 'Any cost' : `Up to ${COST_STEPS[costStep]} pts`, costStep > 0,
          () => setCostStep((costStep + 1) % COST_STEPS.length))}
        <label class="bar-label">Sort:
          <select value={sort} onChange={(e) => setSort((e.target as HTMLSelectElement).value as CardSort)}>
            {SORTS.map((s) => <option value={s}>{s}</option>)}
          </select>
        </label>
        <span class="bar-count">{found.length === cards.size ? `· ${cards.size} cards` : `· ${found.length} of ${cards.size} cards`}</span>
        <label class="bar-label">Map:
          <select value={props.mapId} disabled={session !== null || (props.mapLocked ?? false)} aria-label="Map"
            onChange={(e) => props.onMap((e.target as HTMLSelectElement).value as MapId)}>
            {props.maps.map((m) => <option value={m.id}>{m.name}</option>)}
          </select>
        </label>
      </div>

      {turn !== null && session !== null && (
        <div class="turn-strip">
          <span>Pick order:</span>
          {session.order.map((seat) => {
            const now = draftTurn(session) === seat;
            const done = hasPassed(session, seat);
            return (
              <span class={`turn-seat${now ? ' now' : ''}${done ? ' done' : ''}`} style={{ color: seatCss(seat) }}>
                {now ? '▶ ' : ''}{turn.seatName(seat)}{done ? ' (done)' : ''}
              </span>
            );
          })}
          <span class={`turn-line${myTurn ? ' mine' : ''}`}>
            {draftTurn(session) === null ? 'The draft is over.'
              : myTurn ? `Your pick · ${pointsLeft(session, mySeat)} points and ${zoneLeft(session, mySeat)} start hexes left.`
              : `${turn.seatName(draftTurn(session)!)} is picking…`}
          </span>
        </div>
      )}
      {turn?.problem && <div class="draft-problem" role="alert">{turn.problem}</div>}

      <div class="draft-row-line">
        <button type="button" class="button arrow" aria-label="Scroll left" onClick={() => scroll(-1)}>‹</button>
        <div class="draft-row" ref={row}
          onWheel={(e) => { if (e.deltaY !== 0) { row.current?.scrollBy({ left: Math.sign(e.deltaY) * cardWidth / 2 }); e.preventDefault(); } }}>
          {found.length === 0 && (
            <div class="draft-empty">
              <p>No cards match.</p>
              <button type="button" class="button" onClick={clearFilters}>Clear filters</button>
            </div>
          )}
          {found.map((card) => {
            const n = counts.get(card.id) ?? 0;
            const by = session?.taken.get(card.id);
            const takenBy = by !== undefined && by !== mySeat ? by : null;
            const dimmed = n > 0 && card.unique ? null : whyNotAdd(card);
            return (
              <div class="draft-card" data-card-id={card.id} key={card.id}>
                <div class="draft-tag">
                  {takenBy !== null ? <span style={{ color: seatCss(takenBy) }}>Taken by {turn!.seatName(takenBy)}</span>
                    : n > 0 ? <span class="in-army">{n > 1 ? `In army ×${n}` : 'In army'}</span> : null}
                </div>
                <PortraitCardView card={card} owner={mySeat} size="large" width={cardWidth} {...fresh(card)} wounds={0} markers={[]} active={false}
                  fallen={false} dimmed={dimmed} onPin={() => clickCard(card)} />
              </div>
            );
          })}
        </div>
        <button type="button" class="button arrow" aria-label="Scroll right" onClick={() => scroll(1)}>›</button>
      </div>

      <div class="army-band">
        <div class="army-head">
          <h2 class="heading">Your army</h2>
          <span class="army-totals">
            {draftCost(cards, picks)} / {rules.armyPoints} points · {draftFigures(cards, picks)} of {zoneSize} figures
          </span>
          <span class="army-reason" title={reason ?? undefined}>{reason ?? ''}</span>
          {turn === null && (
            <span class="presets">
              {[...props.armies.values()].map((a) => (
                <button type="button" class="button" onClick={() => props.onPicks(ordered(cards, countsOf(a.cardIds.filter((id) => cards.has(id)))))}>
                  Preset: {a.name}
                </button>
              ))}
              <button type="button" class="button" onClick={() => props.onPicks([])}>Clear</button>
            </span>
          )}
        </div>
        <div class="army-line">
          <button type="button" class="button back" onClick={props.onBack}>Back</button>
          <div class="army-cards">
            {picks.map((id, i) => {
              const card = cards.get(id)!;
              return (
                <div class="army-card" key={`${id}:${i}`}>
                  <PortraitCardView card={card} owner={mySeat} size="small" width={ARMY_CARD_WIDTH} {...fresh(card)} wounds={0} markers={[]} active={false} fallen={false} />
                  {turn === null && (
                    <button type="button" class="button remove" onClick={() => takeOut(id)}
                      aria-label={card.unique ? `Take ${card.name} out` : `Take one ${card.name} out`}
                      title={card.unique ? `Take ${card.name} out` : `Take one ${card.name} out`}>✕</button>
                  )}
                </div>
              );
            })}
          </div>
          <button type="button" class="button start" disabled={startDisabled} onClick={onStartPressed}
            title={turn === null ? undefined : session === null ? 'Lock the map and start taking turns.' : 'Stop picking: your army is final.'}>
            {startText}
          </button>
        </div>
      </div>

      {askPass && session !== null && (
        <Confirm title="Done drafting" text={`You still have ${pointsLeft(session, mySeat)} points to spend. Stop drafting? Your army is final.`}
          ok="Done drafting" cancel="Keep picking" onOk={() => { setAskPass(false); turn?.onPass(); }} onCancel={() => setAskPass(false)} />
      )}
    </div>
  );
}
