// Ported from src/Tactics.Rules/SpecialAttacks.cs (IsSpecial and IsPower live in unitCard.ts as isSpecial and isPower).
// Special attacks: abilities a figure uses in place of all its attacks for the activation. area_attack rolls once against
// every figure in a line or burst; omen_strike rolls the omen die against one enemy. The board-changing powers work the
// same way: exchange, blink and raise. Also the omen_ward reaction, which can turn aside any attack's wounds.
import { tileAt } from './board';
import { openIfOnCoffer } from './coffers';
import { defenseDice, wounds as woundsFrom } from './combat';
import type { UseSpecialAttack } from './commands';
import { OMEN_DIE_SIDES } from './constants';
import { blades, rollDice, rollD20, shields } from './dice';
import type { GameEvent, SpecialHit } from './events';
import { sees, seesHex, toward } from './facings';
import {
  type Figure, type GameState, areEnemies, cardOf, figure, figureAt, figureDistance, footprint, heightAt, isLarge, ownerOf,
} from './gameState';
import { applyWounds, burnIfOnLava, checkOwnFigure } from './gameRules';
import { type Hex, distance, hex, hexAdd, hexEq, hexKey, neighbors } from './hex';
import { hasLineOfSight, sightBetween } from './lineOfSight';
import { claimIfOnShrine } from './shrines';
import { ABILITY_IDS as A, type CardAbility, type UnitCard, cardAbility, isPower, isSpecial, settingsInt, settingsText } from './unitCard';
import { sortedById } from './util';

const byQThenR = (a: Hex, b: Hex): number => a.q - b.q || a.r - b.r;

/** The figure's special attack abilities, in card order (C# `SpecialAttacks.Of`). */
export function specialAttacksOf(card: UnitCard): readonly CardAbility[] {
  return card.abilities.filter(isSpecial);
}

/** Whether the figure may use a special attack now: it's in the active unit and hasn't attacked this activation (C# `MayUse`). */
export function mayUseSpecial(s: GameState, f: Figure): boolean {
  const act = s.current;
  return s.phase === 'Turns' && act !== null && act.unitId === f.unitId && !act.attacked.has(f.id);
}

/**
 * The hexes the ability can be aimed at from where the figure stands (C# `Targets`). A line: each neighbor its line would
 * reach. A burst: each hex within range that the figure can see. An omen strike: each enemy's hex within range that it
 * can see. Only hexes in front of the figure; an omen strike may aim at a large enemy it sees any part of.
 */
export function specialTargets(s: GameState, f: Figure, a: CardAbility): readonly Hex[] {
  const settings = a.settings;
  const range = settingsInt(settings, 'range', 0);
  const tiles = [...s.board.tiles.values()];
  let hexes: Hex[];
  if (a.id === A.AreaAttack && settingsText(settings, 'shape', '') === 'line')
    hexes = neighbors(f.hex).filter((n) => specialArea(s, f, a, n).length > 0);
  else if (a.id === A.AreaAttack)
    hexes = tiles.map((t) => t.hex).filter((h) => !hexEq(h, f.hex) && distance(h, f.hex) <= range && hasLineOfSight(s, f.hex, h));
  else if (a.id === A.OmenStrike)
    hexes = sortedById(s.figures)
      .filter((e) => areEnemies(s, ownerOf(s, e), ownerOf(s, f)) && figureDistance(f, e) <= range && sightBetween(s, f, e) && sees(s, f, e))
      .map((e) => e.hex);
  else if (a.id === A.Exchange)
    hexes = sortedById(s.figures)
      .filter((o) => o.id !== f.id && !isLarge(o) && !areEnemies(s, ownerOf(s, o), ownerOf(s, f))
        && distance(o.hex, f.hex) <= range && hasLineOfSight(s, f.hex, o.hex))
      .map((o) => o.hex);
  else if (a.id === A.Blink)
    hexes = tiles
      .filter((t) => !hexEq(t.hex, f.hex) && distance(t.hex, f.hex) <= range && t.feature === 'None' && figureAt(s, t.hex) === null)
      .map((t) => t.hex);
  else if (a.id === A.Raise && raiseFrom(s, f) !== null)
    hexes = neighbors(f.hex).filter((h) => {
      const t = tileAt(s.board, h);
      return t !== undefined && t.feature === 'None' && t.terrain !== 'Water' && t.terrain !== 'Lava' && figureAt(s, h) === null;
    });
  else hexes = [];
  if (a.id !== A.OmenStrike) hexes = hexes.filter((h) => seesHex(s, f, h));
  return hexes.sort(byQThenR);
}

/**
 * The hexes an area attack aimed at `target` hits (C# `Area`). A line runs from the neighbor `target` outward for up to
 * its length, stopping before a hex that is off the board, holds a terrain piece, or stands more than 1 level above the
 * attacker. A burst is the target hex and every hex within its radius. An omen strike or a power hits only the target.
 */
export function specialArea(s: GameState, f: Figure, a: CardAbility, target: Hex): readonly Hex[] {
  const settings = a.settings;
  if (a.id === A.OmenStrike || isPower(a)) return [target];
  if (settingsText(settings, 'shape', '') === 'burst') {
    const radius = settingsInt(settings, 'radius', 0);
    return [...s.board.tiles.values()].map((t) => t.hex).filter((h) => distance(h, target) <= radius).sort(byQThenR);
  }
  const line: Hex[] = [];
  if (distance(target, f.hex) !== 1) return line;
  const step = hex(target.q - f.hex.q, target.r - f.hex.r);
  const top = heightAt(s, f.hex) + 1;
  let h = target;
  const length = settingsInt(settings, 'length', 0);
  for (let i = 0; i < length; i++) {
    const t = tileAt(s.board, h);
    if (t === undefined || t.feature !== 'None' || t.height > top) break;
    line.push(h);
    h = hexAdd(h, step);
  }
  return line;
}

/**
 * The friendly common squad a Raise by `f` would bring a figure back to: among its owner's squads with a fallen figure,
 * the one with the most fallen, then the lowest unit id (ordinal). Null if none has fallen. Heroes never come back.
 */
export function raiseFrom(s: GameState, f: Figure): string | null {
  const owner = ownerOf(s, f);
  const candidates = [...s.units.values()]
    .filter((u) => u.owner === owner && !s.cards.get(u.cardId)!.unique && s.cards.get(u.cardId)!.size === 1)
    .map((u) => ({ id: u.id, fallen: u.figureIds.filter((id) => !s.figures.has(id)).length }))
    .filter((x) => x.fallen > 0)
    .sort((x, y) => y.fallen - x.fallen || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return candidates[0]?.id ?? null;
}

/** The figures an area attack aimed at `target` would hit: everyone in its area but the attacker, by id (C# `Victims`). */
export function specialVictims(s: GameState, f: Figure, a: CardAbility, target: Hex): Figure[] {
  const area = new Set(specialArea(s, f, a, target).map(hexKey));
  return sortedById(s.figures).filter((v) => v.id !== f.id && footprint(v).some((h) => area.has(hexKey(h))));
}

/** C# `SpecialAttacks.Do`: the UseSpecialAttack handler. Returns the new state and an error, or null on success. */
export function doSpecialAttack(s: GameState, c: UseSpecialAttack, events: GameEvent[]): readonly [GameState, string | null] {
  const own = checkOwnFigure(s, c.player, c.figureId);
  if ('error' in own) return [s, own.error];
  const f = own.fig;
  if (!mayUseSpecial(s, f)) return [s, 'That figure has already attacked.'];
  const ability = specialAttacksOf(cardOf(s, f)).find((a) => a.id === c.abilityId);
  if (ability === undefined) return [s, 'That figure has no such special attack.'];
  if (!specialTargets(s, f, ability).some((h) => hexEq(h, c.target))) return [s, "That special attack can't be aimed there."];

  const act = s.current!;
  s = { ...s, current: { ...act, attacked: new Set(act.attacked).add(f.id), specials: new Set(act.specials).add(f.id) } };
  switch (ability.id) {
    case A.OmenStrike: return [omen(s, f, ability, c.target, events), null];
    case A.Exchange: return [swap(s, f, c.target, events), null];
    case A.Blink: return [blinkTo(s, f, c.target, events), null];
    case A.Raise: return [raiseAt(s, f, c.target, events), null];
    default: return [areaAttack(s, f, ability, c.target, events), null];
  }
}

function areaAttack(s: GameState, f: Figure, a: CardAbility, target: Hex, events: GameEvent[]): GameState {
  const victims = specialVictims(s, f, a, target);
  let [atk, rng] = rollDice(s.rng, settingsInt(a.settings, 'dice', 0));
  const hits: SpecialHit[] = [];
  for (const v of victims) {
    const [def, next] = rollDice(rng, defenseDice(s, f, v));
    rng = next;
    hits.push({ targetId: v.id, defenseFaces: def, wounds: woundsFrom(blades(atk), shields(def)) });
  }
  s = { ...s, rng };
  events.push({
    type: 'SpecialAttackResolved', attackerId: f.id, abilityId: a.id, abilityName: a.name, target,
    area: specialArea(s, f, a, target), attackFaces: atk, hits,
  });
  for (const hit of hits) {
    if (s.phase === 'GameOver') break;
    const v = s.figures.get(hit.targetId);
    if (v === undefined) continue;
    const [warded, w] = applyOmenWard(s, v, hit.wounds, events);
    s = applyWounds(warded, v.id, w, events);
  }
  return s;
}

function omen(s: GameState, f: Figure, a: CardAbility, target: Hex, events: GameEvent[]): GameState {
  const victim = figureAt(s, target)!;
  const needed = settingsInt(a.settings, 'needed', OMEN_DIE_SIDES);
  const [r, rng] = rollD20(s.rng);
  s = { ...s, rng };
  const success = r >= needed;
  events.push({ type: 'OmenRolled', figureId: f.id, abilityId: a.id, abilityName: a.name, roll: r, needed, success });
  if (!success) return s;
  const [warded, w] = applyOmenWard(s, victim, settingsInt(a.settings, 'wounds', 0), events);
  return applyWounds(warded, victim.id, w, events);
}

function swap(s: GameState, f: Figure, target: Hex, events: GameEvent[]): GameState {
  const other = figureAt(s, target)!;
  s = { ...s, figures: new Map(s.figures).set(f.id, { ...f, hex: target }).set(other.id, { ...other, hex: f.hex }) };
  events.push({ type: 'FiguresSwapped', figureId: f.id, otherId: other.id, from: f.hex, to: target });
  s = arrive(s, f.id, events);
  return arrive(s, other.id, events);
}

function blinkTo(s: GameState, f: Figure, target: Hex, events: GameEvent[]): GameState {
  s = { ...s, figures: new Map(s.figures).set(f.id, { ...f, hex: target }) };
  events.push({ type: 'FigureBlinked', figureId: f.id, from: f.hex, to: target });
  return arrive(s, f.id, events);
}

function raiseAt(s: GameState, f: Figure, target: Hex, events: GameEvent[]): GameState {
  const unitId = raiseFrom(s, f)!;
  const id = s.units.get(unitId)!.figureIds.find((i) => !s.figures.has(i))!;
  s = { ...s, figures: new Map(s.figures).set(id, figure(id, unitId, target, 0, null, toward(f.hex, target))) };
  events.push({ type: 'FigureRaised', raiserId: f.id, figureId: id, unitId, at: target });
  return arrive(s, id, events);
}

/** What arriving on a hex does to a figure, as after a move: lava burns, a coffer opens, a shrine is held. */
function arrive(s: GameState, figureId: number, events: GameEvent[]): GameState {
  s = burnIfOnLava(s, figureId, events);
  s = openIfOnCoffer(s, figureId, events);
  return claimIfOnShrine(s, figureId, events);
}

/**
 * Omen Ward: when `wounds` (more than 0) would land on a figure with the ward, it rolls the omen die; on the needed roll
 * the wounds become 0. Returns the state (with the RNG advanced) and the wounds that still land.
 */
export function applyOmenWard(s: GameState, target: Figure, wounds: number, events: GameEvent[]): readonly [GameState, number] {
  const w = wounds <= 0 ? null : cardAbility(cardOf(s, target), A.OmenWard);
  if (w === null) return [s, wounds];
  const needed = settingsInt(w.settings, 'needed', OMEN_DIE_SIDES);
  const [r, rng] = rollD20(s.rng);
  const success = r >= needed;
  events.push({ type: 'OmenRolled', figureId: target.id, abilityId: w.id, abilityName: w.name, roll: r, needed, success });
  return [{ ...s, rng }, success ? 0 : wounds];
}

/** The chance the omen die reaches `needed`. */
export function omenChance(needed: number): number {
  return Math.min(1, Math.max(0, (OMEN_DIE_SIDES - needed + 1) / OMEN_DIE_SIDES));
}
