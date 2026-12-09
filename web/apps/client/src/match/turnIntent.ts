// What the human's pointer means on their activation: given the view, the selection and the hovered hex, what to
// highlight and what a click there would do. A port of Godot's HumanTurnController, MovePreviewController and
// AttackPreviewController, without the drawing. Pure: no DOM, no Three.js. Every command it offers comes from
// `legalCommandsForTurn` or is checked with `apply(view, c).ok`; it never decides a rule itself.
import { oddsAgainst } from '@shackle/ai';
import {
  type CardAbility, type CarriedFigure, type Command, type DiceModifier, type Figure, type GameState, type Hex,
  type MovePreview, type PlayerId,
  ABILITY_IDS, DIRECTIONS, activePlayer, apply, areEnemies, attackDice, attackModifiers, cardAbility, cardOf, carryEligible,
  carryMaxFigures, defaultFacing, defenseDice, defenseModifiers, directionOf, figureAt, footprint, hasLeap, hexAdd, hexEq,
  hexKey, landingFacings, legalCommandsForTurn, livingFiguresOfUnit, moveFigure, movePoints, ownerOf, preview, setDownHexes, sightBetween,
  specialArea, specialAttacksOf, specialVictims, useSpecialAttack,
} from '@shackle/rules';

/**
 * What the human has chosen so far on their activation.
 * - `figure`: a figure is selected; hovering previews its moves and attacks.
 * - `move`: a destination is pinned (a second click moves there). A carrier's pinned move builds its `load`; `loading`
 *   is a figure picked up and waiting for a hex to be set down on.
 * - `attack`: the attack preview is open (modal); `confirmCommand` rolls it.
 * - `aim`: a special attack or power is being aimed; a first click pins a target, a second uses it.
 */
export type Selection =
  | { readonly kind: 'none' }
  | { readonly kind: 'figure'; readonly figureId: number }
  | {
    readonly kind: 'move';
    readonly figureId: number;
    readonly destination: Hex;
    readonly useLeap: boolean;
    readonly load: readonly CarriedFigure[];
    readonly loading: number | null;
  }
  | { readonly kind: 'attack'; readonly figureId: number; readonly targetId: number }
  | { readonly kind: 'aim'; readonly figureId: number; readonly abilityId: string; readonly pinned: Hex | null };

export const NO_SELECTION: Selection = { kind: 'none' };

/** One source of dice in an attack preview, for the attacker's or the defender's side. */
export type OddsModifier = { readonly name: string; readonly dice: number; readonly side: 'attack' | 'defense' };

/** An attack's dice and odds, from the rules' combat-dice queries and `oddsAgainst`. */
export type AttackPreview = {
  readonly attackerId: number;
  readonly targetId: number;
  readonly attackDice: number;
  readonly defenseDice: number;
  readonly expectedWounds: number;
  readonly killChance: number;
  readonly modifiers: readonly OddsModifier[];
};

/** The move panel: the route the rules would walk, and the Use Leap choice. */
export type MoveInfo = {
  readonly preview: MovePreview;
  readonly movePoints: number;
  /** Both a plain and a Leap route exist and differ: the toggle is offered. */
  readonly leapChoice: boolean;
  /** Only a Leap reaches it. */
  readonly leapOnly: boolean;
  readonly useLeap: boolean;
  readonly pinned: boolean;
};

export type Highlights = {
  /** The selected figure's hexes. */
  readonly selected: readonly Hex[];
  /** With nothing selected: the acting unit's figures that can act. */
  readonly ready: readonly number[];
  /** Where the selected figure can move. */
  readonly reachable: readonly Hex[];
  /** The previewed route. */
  readonly path: readonly Hex[];
  /** The facing arrows round `facingAt`: landing facings for a pinned move, or turning in place. */
  readonly facings: readonly number[];
  readonly facingAt: Hex | null;
  /** The arrow shown brightest: the facing it would land with, or its own facing. */
  readonly facing: number | null;
  /** Figures the selected figure may attack. */
  readonly targets: readonly number[];
  /**
   * The line of sight from the selected figure to a hovered or previewed enemy: attacker's hex, target's hex. Shown for
   * any enemy, attackable or not, so a blocked line reads red.
   */
  readonly los: [Hex, Hex] | null;
  /** Whether that line is clear, as the rules see it (`sightBetween`); true for a legal target. turnIntent always sets it. */
  readonly losClear?: boolean;
  /** Where an aimed special attack or power may go. */
  readonly specialTargets: readonly Hex[];
  /** The hexes the aimed special attack would hit. */
  readonly area: readonly Hex[];
  /** A carrier's pinned move: figures it could take along, the load (set-down hexes and the one being placed), and where that one may be set down. */
  readonly carry: readonly Hex[];
  readonly carried: readonly Hex[];
  readonly setDown: readonly Hex[];
};

export type Intent = {
  readonly highlights: Highlights;
  /** The command a click on the hovered hex sends, or null. */
  readonly click: Command | null;
  /** The selection after a click that sends nothing, or null to leave it as it is. */
  readonly next: Selection | null;
  /** A figure a click there would only show the card of. */
  readonly inspect: number | null;
  readonly odds: AttackPreview | null;
  readonly move: MoveInfo | null;
  /** The selected figure's special attacks and powers usable now. */
  readonly specials: readonly { readonly id: string; readonly name: string }[];
  /** Who the aimed special attack would catch. */
  readonly victims: readonly number[];
};

const NO_HIGHLIGHTS: Highlights = {
  selected: [], ready: [], reachable: [], path: [], facings: [], facingAt: null, facing: null, targets: [], los: null, losClear: true,
  specialTargets: [], area: [], carry: [], carried: [], setDown: [],
};

export const NO_INTENT: Intent = {
  highlights: NO_HIGHLIGHTS, click: null, next: null, inspect: null, odds: null, move: null, specials: [], victims: [],
};

/** `legalCommandsForTurn` per view: hovering asks for it on every move of the pointer, and a view never changes. */
const legalCache = new WeakMap<GameState, Command[]>();

/** The human's legal commands: none unless it is their activation. Worked out once per view. */
export function legalFor(view: GameState, me: PlayerId): Command[] {
  if (view.phase !== 'Turns' || view.current === null || activePlayer(view) !== me) return [];
  let legal = legalCache.get(view);
  if (legal === undefined) {
    legal = legalCommandsForTurn(view);
    legalCache.set(view, legal);
  }
  return legal;
}

/** Whether a legal command moves, turns, attacks or uses a special attack with this figure. */
function actsWith(c: Command, figureId: number): boolean {
  switch (c.type) {
    case 'MoveFigure': case 'TurnFigure': case 'UseSpecialAttack': return c.figureId === figureId;
    case 'AttackFigure': return c.attackerId === figureId;
    default: return false;
  }
}

const commandKey = (c: Command): string => JSON.stringify(c);

/** `c` if the rules allow it now (it is a legal command, or `apply` accepts it), else null. */
function checked(view: GameState, legal: readonly Command[], c: Command): Command | null {
  const key = commandKey(c);
  if (legal.some((x) => commandKey(x) === key)) return c;
  return apply(view, c).ok ? c : null;
}

/** The figures of the acting unit that can act now. */
export function readyFigures(view: GameState, legal: readonly Command[]): number[] {
  if (view.current === null) return [];
  return livingFiguresOfUnit(view, view.units.get(view.current.unitId)!)
    .map((f) => f.id).filter((id) => legal.some((c) => actsWith(c, id))).sort((a, b) => a - b);
}

/** The selection as it stands in this view: a figure that can no longer act drops it. */
function normalize(view: GameState, legal: readonly Command[], sel: Selection): Selection {
  if (sel.kind === 'none') return sel;
  if (!view.figures.has(sel.figureId) || !legal.some((c) => actsWith(c, sel.figureId))) return NO_SELECTION;
  if (sel.kind === 'attack' && !legal.some((c) => c.type === 'AttackFigure' && c.attackerId === sel.figureId && c.targetId === sel.targetId))
    return { kind: 'figure', figureId: sel.figureId };
  if (sel.kind === 'aim' && aimTargets(legal, sel.figureId, sel.abilityId).length === 0)
    return { kind: 'figure', figureId: sel.figureId };
  if (sel.kind === 'move' && !isDestination(legal, sel.figureId, sel.destination)) return { kind: 'figure', figureId: sel.figureId };
  return sel;
}

const isDestination = (legal: readonly Command[], figureId: number, h: Hex): boolean =>
  legal.some((c) => c.type === 'MoveFigure' && c.figureId === figureId && hexEq(c.destination, h));

const aimTargets = (legal: readonly Command[], figureId: number, abilityId: string): Hex[] =>
  legal.flatMap((c) => (c.type === 'UseSpecialAttack' && c.figureId === figureId && c.abilityId === abilityId ? [c.target] : []));

const attackTargets = (legal: readonly Command[], figureId: number): number[] =>
  legal.flatMap((c) => (c.type === 'AttackFigure' && c.attackerId === figureId ? [c.targetId] : []));

const contains = (hs: readonly Hex[], h: Hex): boolean => hs.some((x) => hexEq(x, h));

type Routes = { readonly plain: MovePreview | null; readonly leap: MovePreview | null };

const sameRoute = (a: MovePreview, b: MovePreview): boolean =>
  a.cost === b.cost && a.path.length === b.path.length && a.path.every((h, i) => hexEq(h, b.path[i]!))
  && a.strikers.length === b.strikers.length && a.strikers.every((x, i) => x === b.strikers[i]);

/**
 * The routes to a legal destination: the plain one and, for a figure with Leap, the Leap one when it differs. Null if
 * the hex isn't a legal destination (Godot `MoveRoutes`).
 */
function moveRoutes(view: GameState, legal: readonly Command[], figureId: number, h: Hex, facing: number | null): Routes | null {
  if (!isDestination(legal, figureId, h)) return null;
  const plain = preview(view, figureId, h, false, facing);
  let leap = hasLeap(cardOf(view, view.figures.get(figureId)!)) ? preview(view, figureId, h, true, facing) : null;
  if (plain !== null && leap !== null && sameRoute(plain, leap)) leap = null;
  return plain === null && leap === null ? null : { plain, leap };
}

/** For a newly previewed hex, Leap starts on only if it avoids some disengage strikes. */
const defaultLeap = (r: Routes): boolean =>
  r.plain === null || (r.leap !== null && r.leap.strikers.length < r.plain.strikers.length);

function shownRoute(r: Routes, useLeap: boolean): MovePreview {
  const choice = r.plain !== null && r.leap !== null;
  return r.plain === null || (choice && useLeap) ? r.leap! : r.plain;
}

function moveInfo(view: GameState, f: Figure, r: Routes, shown: MovePreview, pinned: boolean): MoveInfo {
  return {
    preview: shown, movePoints: movePoints(view, f), leapChoice: r.plain !== null && r.leap !== null,
    leapOnly: r.plain === null, useLeap: shown.useLeap, pinned,
  };
}

/** The name of one source of dice, as the Godot attack panel words it. */
function modifierName(m: DiceModifier, side: 'attack' | 'defense'): string {
  switch (m.kind) {
    case 'Base': return side === 'attack' ? 'Attack' : 'Defense';
    case 'HigherGround': return 'Higher ground';
    case 'Behind': return 'From behind';
    case 'Ability': return m.abilityName ?? 'Ability';
    case 'Terrain': return 'On ice';
    case 'Shrine': return `${m.shrine} Shrine`;
  }
}

/** The dice and odds of `attackerId` attacking `targetId`, from the rules' combat queries and `oddsAgainst`. */
export function attackPreview(view: GameState, attackerId: number, targetId: number): AttackPreview {
  const a = view.figures.get(attackerId)!;
  const t = view.figures.get(targetId)!;
  const ad = attackDice(view, a, t);
  const dd = defenseDice(view, a, t);
  const { expected, kill } = oddsAgainst(ad, dd, cardOf(view, t).life - t.wounds);
  const modifiers: OddsModifier[] = [
    ...attackModifiers(view, a, t).map((m) => ({ name: modifierName(m, 'attack'), dice: m.dice, side: 'attack' as const })),
    ...defenseModifiers(view, a, t).map((m) => ({ name: modifierName(m, 'defense'), dice: m.dice, side: 'defense' as const })),
  ];
  return { attackerId, targetId, attackDice: ad, defenseDice: dd, expectedWounds: expected, killChance: kill, modifiers };
}

/** What a hovered figure means with `figureId` selected: an attack, another figure to select, or a card to show. */
function figureClick(
  view: GameState, legal: readonly Command[], ready: readonly number[], selected: number | null, hf: Figure,
): Pick<Intent, 'next' | 'inspect' | 'odds'> & Pick<Highlights, 'los' | 'losClear'> {
  if (selected !== null && attackTargets(legal, selected).includes(hf.id))
    return {
      next: { kind: 'attack', figureId: selected, targetId: hf.id }, inspect: null,
      odds: attackPreview(view, selected, hf.id), los: [view.figures.get(selected)!.hex, hf.hex], losClear: true,
    };
  if (hf.id === selected) return { next: null, inspect: null, odds: null, los: null, losClear: true };
  if (ready.includes(hf.id)) return { next: { kind: 'figure', figureId: hf.id }, inspect: null, odds: null, los: null, losClear: true };
  // An enemy it can't attack: still draw the line, coloured by whether the rules see it as clear.
  const f = selected === null ? undefined : view.figures.get(selected);
  if (f !== undefined && areEnemies(view, ownerOf(view, f), ownerOf(view, hf)))
    return { next: null, inspect: hf.id, odds: null, los: [f.hex, hf.hex], losClear: sightBetween(view, f, hf) };
  return { next: null, inspect: hf.id, odds: null, los: null, losClear: true };
}

/** The selected figure's usable specials, in card order. */
function specialsOf(view: GameState, legal: readonly Command[], f: Figure): { id: string; name: string }[] {
  const usable = new Set(legal.flatMap((c) => (c.type === 'UseSpecialAttack' && c.figureId === f.id ? [c.abilityId] : [])));
  return specialAttacksOf(cardOf(view, f)).filter((a) => usable.has(a.id)).map((a) => ({ id: a.id, name: a.name }));
}

/** The facing a hex beside a pinned destination stands for, if the figure can land facing it. */
function facingToward(view: GameState, f: Figure, destination: Hex, h: Hex | null): number | null {
  if (h === null) return null;
  const d = directionOf(destination, h);
  return d !== null && landingFacings(view, f, destination).includes(d) ? d : null;
}

/** The move command for a pinned move, with its load. */
function pinnedMove(me: PlayerId, sel: Extract<Selection, { kind: 'move' }>, facing: number | null): Command {
  return moveFigure(me, sel.figureId, sel.destination, sel.useLeap, sel.load.length === 0 ? null : [...sel.load], facing);
}

function setDownFor(view: GameState, carrier: Figure, sel: Extract<Selection, { kind: 'move' }>, figureId: number): Hex[] {
  const lifted = new Set([...sel.load.map((c) => c.figureId), figureId]);
  return setDownHexes(view, carrier, sel.destination, view.figures.get(figureId)!, lifted, sel.load.map((c) => c.setDown));
}

/**
 * What the pointer at `hovered` means for `me`: highlights, and what a click there would do. Empty unless it is `me`'s
 * activation. The caller gates input on playback (see MatchModel).
 */
export function turnIntent(view: GameState, me: PlayerId, selection: Selection, hovered: Hex | null): Intent {
  const legal = legalFor(view, me);
  if (legal.length === 0) return NO_INTENT;
  const sel = normalize(view, legal, selection);
  const ready = readyFigures(view, legal);
  const hf = hovered === null ? null : figureAt(view, hovered);

  if (sel.kind === 'none') {
    const base = { ...NO_INTENT, highlights: { ...NO_HIGHLIGHTS, ready } };
    if (hf === null) return base;
    const r = figureClick(view, legal, ready, null, hf);
    return { ...base, next: r.next, inspect: r.inspect };
  }

  const f = view.figures.get(sel.figureId)!;
  const card = cardOf(view, f);
  const specials = specialsOf(view, legal, f);
  const targets = attackTargets(legal, f.id);
  const reachableHexes: Hex[] = [];
  const seen = new Set<string>();
  for (const c of legal)
    if (c.type === 'MoveFigure' && c.figureId === f.id && !seen.has(hexKey(c.destination))) {
      seen.add(hexKey(c.destination));
      reachableHexes.push(c.destination);
    }
  const turns = legal.flatMap((c) => (c.type === 'TurnFigure' && c.figureId === f.id ? [c.facing] : []));
  const base: Highlights = {
    ...NO_HIGHLIGHTS, selected: footprint(f), reachable: reachableHexes, targets,
    ...(turns.length > 0 ? { facings: [...turns, f.facing].sort((a, b) => a - b), facingAt: f.hex, facing: f.facing } : {}),
  };
  const intent: Intent = { ...NO_INTENT, highlights: base, specials };

  if (sel.kind === 'attack') {
    const t = view.figures.get(sel.targetId)!;
    // The preview is modal: board clicks do nothing until it is rolled or cancelled.
    return { ...intent, odds: attackPreview(view, f.id, t.id), highlights: { ...base, los: [f.hex, t.hex] } };
  }

  if (sel.kind === 'aim') {
    const ability = cardAbility(card, sel.abilityId)!;
    const aimAt = aimTargets(legal, f.id, sel.abilityId);
    const at = hovered === null ? null : hf !== null ? hf.hex : hovered;
    const focus = sel.pinned ?? (at !== null && contains(aimAt, at) ? at : null);
    const highlights: Highlights = {
      ...NO_HIGHLIGHTS, selected: footprint(f), specialTargets: aimAt,
      area: focus === null ? [] : specialArea(view, f, ability, focus),
    };
    const victims = focus === null ? [] : specialVictims(view, f, ability as CardAbility, focus).map((v) => v.id);
    const aimed: Intent = { ...intent, highlights, victims };
    if (at === null) return aimed;
    if (!contains(aimAt, at)) return { ...aimed, next: { kind: 'figure', figureId: f.id } };
    if (sel.pinned !== null && hexEq(sel.pinned, at))
      return { ...aimed, click: checked(view, legal, useSpecialAttack(me, f.id, sel.abilityId, at)) };
    return { ...aimed, next: { ...sel, pinned: at } };
  }

  if (sel.kind === 'figure') {
    if (hf !== null) {
      const r = figureClick(view, legal, ready, f.id, hf);
      return { ...intent, next: r.next, inspect: r.inspect, odds: r.odds, highlights: { ...base, los: r.los, losClear: r.losClear } };
    }
    if (hovered === null) return intent;
    const routes = moveRoutes(view, legal, f.id, hovered, null);
    if (routes === null) return intent;
    const useLeap = defaultLeap(routes);
    const shown = shownRoute(routes, useLeap);
    return {
      ...intent,
      highlights: { ...base, path: shown.path },
      move: moveInfo(view, f, routes, shown, false),
      next: { kind: 'move', figureId: f.id, destination: hovered, useLeap: shown.useLeap, load: [], loading: null },
    };
  }

  // A pinned move.
  const clicked = hf !== null ? hf.hex : hovered;
  const hoverFacing = sel.loading === null ? facingToward(view, f, sel.destination, clicked) : null;
  const routes = moveRoutes(view, legal, f.id, sel.destination, hoverFacing)
    ?? moveRoutes(view, legal, f.id, sel.destination, null)!;
  const shown = shownRoute(routes, sel.useLeap);
  let highlights: Highlights = { ...base, path: shown.path };
  if (sel.loading === null)
    highlights = {
      ...highlights, facings: landingFacings(view, f, sel.destination), facingAt: sel.destination,
      facing: hoverFacing ?? defaultFacing(view, f, shown.path),
    };
  else highlights = { ...highlights, facings: [], facingAt: null, facing: null };

  // Carrying: who could come along, the load, and where the one picked up may be set down.
  const carry = cardAbility(card, ABILITY_IDS.Carry);
  const eligible = carry === null ? [] : carryEligible(view, f);
  if (eligible.length > 0) {
    const loaded = new Set(sel.load.map((c) => c.figureId));
    highlights = {
      ...highlights,
      carry: eligible.filter((e) => !loaded.has(e.id) && e.id !== sel.loading).map((e) => e.hex),
      carried: [...sel.load.map((c) => c.setDown), ...(sel.loading === null ? [] : [view.figures.get(sel.loading)!.hex])],
      setDown: sel.loading === null ? [] : setDownFor(view, f, sel, sel.loading),
    };
  }
  const pinned: Intent = { ...intent, highlights, move: moveInfo(view, f, routes, shown, true) };
  if (hovered === null || clicked === null) return pinned;

  // 1. The load: set the one picked up down on a lit hex, or pick up (or put back) a figure beside the carrier.
  if (carry !== null && eligible.length > 0) {
    if (sel.loading !== null && contains(highlights.setDown, clicked))
      return { ...pinned, next: { ...sel, load: [...sel.load, { figureId: sel.loading, setDown: clicked }], loading: null } };
    const e = eligible.find((x) => hexEq(x.hex, clicked));
    if (e !== undefined) {
      if (sel.load.some((c) => c.figureId === e.id)) return { ...pinned, next: { ...sel, load: sel.load.filter((c) => c.figureId !== e.id), loading: null } };
      if (sel.loading === e.id) return { ...pinned, next: { ...sel, loading: null } };
      if (sel.load.length < carryMaxFigures(carry)) return { ...pinned, next: { ...sel, loading: e.id } };
      return pinned; // full: the click is spent on the load and does nothing
    }
  }
  // 2. A hex beside the destination, under one of its arrows: land facing it.
  if (hoverFacing !== null) return { ...pinned, click: checked(view, legal, pinnedMove(me, sel, hoverFacing)) };
  // 3. A figure: attack it, unpin (the mover itself), select another, or show its card.
  if (hf !== null) {
    if (hf.id === f.id) return { ...pinned, next: { kind: 'figure', figureId: f.id } };
    const r = figureClick(view, legal, ready, f.id, hf);
    return { ...pinned, next: r.next, inspect: r.inspect, odds: r.odds, highlights: { ...highlights, los: r.los, losClear: r.losClear } };
  }
  // 4. The destination again moves there; another blue hex pins that one instead.
  if (hexEq(hovered, sel.destination)) return { ...pinned, click: checked(view, legal, pinnedMove(me, sel, null)) };
  const other = moveRoutes(view, legal, f.id, hovered, null);
  if (other === null) return pinned;
  return {
    ...pinned,
    next: { kind: 'move', figureId: f.id, destination: hovered, useLeap: shownRoute(other, defaultLeap(other)).useLeap, load: [], loading: null },
  };
}

/**
 * A facing arrow chosen: for a pinned move, land facing it (if the rules allow it); otherwise turn the selected figure in
 * place. Null when the arrow does nothing (the way it already faces, or a facing the rules don't allow).
 */
export function facingCommand(view: GameState, me: PlayerId, selection: Selection, facing: number): Command | null {
  const legal = legalFor(view, me);
  const sel = normalize(view, legal, selection);
  if (sel.kind === 'move') {
    if (sel.loading !== null || facing < 0 || facing > 5) return null;
    const f = view.figures.get(sel.figureId)!;
    if (facingToward(view, f, sel.destination, hexAdd(sel.destination, DIRECTIONS[facing]!)) === null) return null;
    return checked(view, legal, pinnedMove(me, sel, facing));
  }
  if (sel.kind !== 'figure') return null;
  return legal.find((c) => c.type === 'TurnFigure' && c.figureId === sel.figureId && c.facing === facing) ?? null;
}

/** The HUD's Roll or Move button (or a pinned aim's use): the command the selection is waiting to send, or null. */
export function confirmCommand(view: GameState, me: PlayerId, selection: Selection): Command | null {
  const legal = legalFor(view, me);
  const sel = normalize(view, legal, selection);
  switch (sel.kind) {
    case 'attack':
      return legal.find((c) => c.type === 'AttackFigure' && c.attackerId === sel.figureId && c.targetId === sel.targetId) ?? null;
    case 'move':
      return sel.loading === null ? checked(view, legal, pinnedMove(me, sel, null)) : null;
    case 'aim':
      return sel.pinned === null ? null : checked(view, legal, useSpecialAttack(me, sel.figureId, sel.abilityId, sel.pinned));
    default:
      return null;
  }
}

/** Esc: the selection one step back (aim, attack preview or pinned move back to the figure), or null if none is up. */
export function backOut(selection: Selection): Selection | null {
  return selection.kind === 'aim' || selection.kind === 'attack' || selection.kind === 'move'
    ? { kind: 'figure', figureId: selection.figureId } : null;
}

/** Starts aiming one of the selected figure's specials, if the rules let it use it now. */
export function aimSelection(view: GameState, me: PlayerId, selection: Selection, abilityId: string): Selection | null {
  const legal = legalFor(view, me);
  const sel = normalize(view, legal, selection);
  if (sel.kind === 'none' || aimTargets(legal, sel.figureId, abilityId).length === 0) return null;
  return { kind: 'aim', figureId: sel.figureId, abilityId, pinned: null };
}

/** Selects a figure if it can act now. */
export function selectFigure(view: GameState, me: PlayerId, figureId: number): Selection | null {
  return readyFigures(view, legalFor(view, me)).includes(figureId) ? { kind: 'figure', figureId } : null;
}

/** The Use Leap toggle for a pinned move, when both routes exist. */
export function withLeap(view: GameState, me: PlayerId, selection: Selection, on: boolean): Selection | null {
  const legal = legalFor(view, me);
  const sel = normalize(view, legal, selection);
  if (sel.kind !== 'move') return null;
  const r = moveRoutes(view, legal, sel.figureId, sel.destination, null);
  if (r === null || r.plain === null || r.leap === null) return null;
  return { ...sel, useLeap: shownRoute(r, on).useLeap };
}

/** The selection kept after the view changes: the figure, if it can still act (pins and previews are dropped). */
export function keptSelection(view: GameState, me: PlayerId, selection: Selection): Selection {
  if (selection.kind === 'none') return selection;
  return selectFigure(view, me, selection.figureId) ?? NO_SELECTION;
}
