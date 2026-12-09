// Rules events become playback steps: what the table, the HUD, the dice tray and the sounds do, one step after another,
// following the per-event switch of Godot's EventPlayer.cs (its order, waits and log lines). Pure: no Three.js and no
// DOM, so it runs in node. It never re-runs a rule: positions, dice faces and wounds all come from the events, and the
// only thing tracked is where each figure stands as the events move it, so a strike knows whether it is a lunge or a shot.
import {
  type CofferFace, type DieFace, type GameEvent, type GameState, type Hex, type PlayerId, type Shrine, type Unit,
  cardOf, directionOf, distance, flies, hexEq, shrineOf, toward,
} from '@shackle/rules';
import {
  type Rgba, BLOCKED_COLOR, BURN_COLOR, COFFER_GLOW, MEND_COLOR, OMEN_COLOR, POWER_COLOR, SNARE_COLOR, WOUND_COLOR,
  cofferFaceName, playerColor, shrineColor, shrineName,
} from '../table/visualCatalog';
import { type SoundId } from '../audio/soundBank';
import { type SeatNames, numeral, playerName, unitCardName } from '../ui/names';
import { LARGE_HOP_FACTOR, PACING } from './pacing';

/** A figure's place on the table: its head hex, a large figure's tail, and its facing. */
export type Pose = { readonly hex: Hex; readonly tail: Hex | null; readonly facing: number };

/** Words rising from a figure ("-2", "Blocked", "Risen"), in a colour. */
export type FloatText = { readonly text: string; readonly color: Rgba };

/** What a dice step throws. Faces and wounds are the event's own. */
export type DiceSpec =
  | {
    readonly mode: 'combat'; readonly title: string; readonly attack: readonly DieFace[]; readonly defense: readonly DieFace[] | null;
    readonly wounds: number; readonly defenderId: number | null;
    /** The defending figure is the viewer's: the defense waits for their click (when playback is interactive). */
    readonly defenderMine: boolean;
  }
  | { readonly mode: 'omen'; readonly title: string; readonly value: number; readonly needed: number; readonly success: boolean }
  | {
    readonly mode: 'initiative';
    readonly rolls: readonly { readonly player: PlayerId; readonly value: number; readonly name: string }[];
    readonly turnOrder: readonly PlayerId[];
    /** The viewer rolls in it: only then does the tray wait for their Roll and Begin (an eliminated or watching
     * player is never asked). */
    readonly mine: boolean;
  };

/** What every step carries: how long it holds at game speed 1, its sound, its log line, and which event it plays. */
type StepBase = {
  /** Seconds at game speed 1 (the player scales it). Dice steps wait on the tray instead and say 0. */
  readonly durationSec: number;
  readonly sound?: SoundId;
  /** The Godot log line this step writes as it starts. */
  readonly log?: string;
  /** The log line's colour, as CSS. */
  readonly logColor?: string;
  readonly logStrong?: boolean;
  /** The figure's flash as the step starts. */
  readonly flash?: Rgba;
  /** Words rising from the step's figure as it starts. */
  readonly float?: FloatText;
  /** Index of the event in the batch this step plays. */
  readonly event: number;
};

export type Step = StepBase & (
  /** A log line (or nothing at all) and a hold. */
  | { readonly kind: 'log' }
  /** A figure's own animation: walk as a move starts, idle as it ends. */
  | { readonly kind: 'anim'; readonly figureId: number; readonly anim: 'walk' | 'idle' }
  /** One hop of a walking figure, `path[0]` to `path[1]`, arcing higher by the height difference. A large figure's tail follows onto `tail`. */
  | { readonly kind: 'hop'; readonly figureId: number; readonly path: readonly [Hex, Hex]; readonly tail: Hex | null; readonly facing: number; readonly large: boolean }
  /** A flier's move: up above everything on `over`, across one hex at a time, then down onto `to`. */
  | { readonly kind: 'glide'; readonly figureId: number; readonly phase: 'up' | 'across' | 'down'; readonly to: Hex; readonly over: readonly Hex[]; readonly pose: Pose }
  /** A figure turning to its facing (`pose`), or a large figure pivoting on its head so its tail swings to `pose.tail`. */
  | { readonly kind: 'turn'; readonly figureId: number; readonly pose: Pose; readonly pivot: boolean }
  /** A melee strike: the attacker lunges toward its target and steps back, then stands as `pose` again. */
  | { readonly kind: 'lunge'; readonly figureId: number; readonly targetId: number; readonly pose: Pose }
  /** A ranged strike: a shot arcs from the attacker to its target, `distance` hexes away. */
  | { readonly kind: 'projectile'; readonly figureId: number; readonly targetId: number; readonly distance: number; readonly pose: Pose }
  /** The attacker of a special attack turns toward the aimed hex (or, with `toward` null, back to `pose`), lighting `area` (null clears it). */
  | { readonly kind: 'aim'; readonly figureId: number | null; readonly toward: Hex | null; readonly pose: Pose | null; readonly area: readonly Hex[] | null }
  /** The dice tray rolls; playback waits until it has shown its result. */
  | { readonly kind: 'dice'; readonly dice: DiceSpec }
  /** After the dice: the log line, and over a target that took nothing, "Blocked" and a pause (ShowHit). */
  | { readonly kind: 'result'; readonly figureId: number | null; readonly wounds: number }
  /** The wounded figure flashes red, plays its hit and "-N" rises from it. */
  | { readonly kind: 'wound'; readonly figureId: number }
  /** A figure on lava flashes orange before its wound. */
  | { readonly kind: 'burn'; readonly figureId: number }
  /** A figure dragged down onto `to`. */
  | { readonly kind: 'pull'; readonly figureId: number; readonly pose: Pose }
  /** A destroyed figure falls (away from `from`, the hex of the one who struck it), sinks and is gone. */
  | { readonly kind: 'topple'; readonly figureId: number; readonly from: Hex | null }
  /** Two figures trade places. */
  | { readonly kind: 'swap'; readonly figureId: number; readonly otherId: number; readonly pose: Pose; readonly otherPose: Pose }
  /** A figure shrinks away and grows back on `pose.hex`. */
  | { readonly kind: 'blink'; readonly figureId: number; readonly pose: Pose }
  /** A carried figure rides up off its hex, across and down beside its carrier, facing as it does. */
  | { readonly kind: 'carry'; readonly figureId: number; readonly carrierId: number; readonly from: Hex; readonly pose: Pose }
  /** A fallen figure stands again on `at`. */
  | { readonly kind: 'raise'; readonly figureId: number; readonly at: Hex; readonly facing: number }
  /** A figure heals by a coffer's salve. */
  | { readonly kind: 'heal'; readonly figureId: number }
  /** A healer mends a friend. */
  | { readonly kind: 'mend'; readonly figureId: number }
  /** A figure holds a shrine. */
  | { readonly kind: 'shrine'; readonly figureId: number }
  /** A sealed coffer breaks open under a figure: the hex shows it open, and the shrine its stone makes ('None' if not). */
  | { readonly kind: 'coffer'; readonly figureId: number; readonly at: Hex; readonly shrine: Shrine }
  /** A figure's omen: it flashes and its roll rises from it (the omen die follows as a dice step). */
  | { readonly kind: 'omen'; readonly figureId: number }
  /** A banner on the open table; a turn's banner also turns its order marker face up (`reveal`). */
  | {
    readonly kind: 'banner'; readonly text: string; readonly color: string | null;
    readonly reveal: { readonly player: PlayerId; readonly orderIndex: number; readonly skipped: boolean; readonly unitId: string } | null;
  }
);

export type StepKind = Step['kind'];

/** Godot's log colours that are not catalog colours (EventPlayer.cs). */
const DESTROYED_LOG = '#ff7060';
const BURN_LOG = '#ff9a40';

function cssOf(c: Rgba): string {
  return `rgb(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)})`;
}

const capitalize = (s: string): string => (s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1));
const wounds = (n: number): string => `${n} wound(s)`;

/** Where a figure is as the batch plays, and whose it is. */
type Tracked = { hex: Hex; tail: Hex | null; facing: number; readonly owner: PlayerId; readonly unitId: string; readonly flier: boolean };

/**
 * How Godot's MatchNaming names players and figures in the log. `me` is the viewer's seat, or null when watching the
 * computer play (no one is "you" then).
 */
export class Naming {
  constructor(private readonly view: GameState, private readonly me: PlayerId | null, private readonly names?: SeatNames) {}

  /** "P2", as the log names a player. */
  tag(p: PlayerId): string {
    return `P${p + 1}`;
  }

  /** "You", "Computer", "Computer 2", or "Player 3" when watching (names.ts, as the HUD words it). */
  player(p: PlayerId): string {
    return playerName(this.view, this.me, p, this.names);
  }

  private isYou(p: PlayerId): boolean {
    return this.me !== null && p === this.me;
  }

  private unitOfFigure(id: number): Unit | undefined {
    for (const u of this.view.units.values()) if (u.figureIds.includes(id)) return u;
    return undefined;
  }

  /** A figure's name in the log: its unit's name, with "your" on yours (MatchNaming.FigureName). */
  figure(id: number): string {
    const u = this.unitOfFigure(id);
    if (u === undefined) return `#${id}`;
    return this.isYou(u.owner) ? `your ${unitCardName(this.view, u)}` : this.unit(u.id);
  }

  /** A unit's card name, with its owner in front when more than one player fields that card (MatchNaming.UnitName). */
  unit(unitId: string): string {
    const u = this.view.units.get(unitId);
    if (u === undefined) return unitId;
    const name = unitCardName(this.view, u);
    const owners = new Set([...this.view.units.values()].filter((x) => x.cardId === u.cardId).map((x) => x.owner));
    if (owners.size < 2) return name;
    return this.isYou(u.owner) ? `Your ${name}` : `${this.tag(u.owner)} ${name}`;
  }

  /** A unit's card name alone (MatchNaming.CardName). */
  card(unitId: string): string {
    const u = this.view.units.get(unitId);
    return u === undefined ? unitId : unitCardName(this.view, u);
  }

  /** A turn's banner: "Your turn — Order I: Warden Halveth" (MatchNaming.TurnBannerText). */
  turnBanner(p: PlayerId, orderIndex: number, unitId: string): string {
    const who = this.isYou(p) ? 'Your turn' : this.player(p);
    return `${who} — Order ${numeral(orderIndex)}: ${this.card(unitId)}`;
  }

  owns(p: PlayerId | undefined): boolean {
    return p !== undefined && this.isYou(p);
  }
}

/** The colour a coffer's face glows in the log and over its opener (EventPlayer CofferOpened). */
function cofferColor(face: CofferFace): Rgba {
  switch (face) {
    case 'Ember': case 'Iron': case 'Wind': return shrineColor(shrineOf(face));
    case 'Salve': return MEND_COLOR;
    case 'Snare': return SNARE_COLOR;
    default: return COFFER_GLOW;
  }
}

/** "Warden Halveth's turn is over": the banner after the human ends an activation, before the next turn's. */
export function turnOverStep(before: GameState, me: PlayerId | null, unitId: string, names?: SeatNames): Step {
  return {
    kind: 'banner', text: `${new Naming(before, me, names).unit(unitId)}'s turn is over`, color: null, reveal: null,
    durationSec: PACING.BANNER, event: 0,
  };
}

/**
 * The steps that play `events`, starting from `before` (the view the table shows now) as seen by `me` (null when
 * watching). One or more steps per event, in the order and with the waits of Godot's EventPlayer.
 */
export function timeline(events: readonly GameEvent[], before: GameState, me: PlayerId | null, names?: SeatNames): Step[] {
  const name = new Naming(before, me, names);
  const tracked = new Map<number, Tracked>();
  for (const f of before.figures.values()) {
    const owner = before.units.get(f.unitId)?.owner ?? 0;
    tracked.set(f.id, { hex: f.hex, tail: f.tail, facing: f.facing, owner, unitId: f.unitId, flier: flies(cardOf(before, f)) });
  }
  const pose = (t: Tracked): Pose => ({ hex: t.hex, tail: t.tail, facing: t.facing });
  const ownerOf = (id: number): PlayerId | undefined => {
    const t = tracked.get(id);
    if (t !== undefined) return t.owner;
    for (const u of before.units.values()) if (u.figureIds.includes(id)) return u.owner;
    return undefined;
  };
  /** The last figure struck, and where its attacker stood: a destroyed figure falls away from it. */
  let lastHit: { figureId: number; from: Hex } | null = null;

  const steps: Step[] = [];
  events.forEach((e, event) => {
    const push = (s: Step | Omit<Step, 'event'>): void => { steps.push({ ...s, event } as Step); };
    const sizeBefore = steps.length;

    /** The attacker turns to its target and lunges (beside it, or `alwaysMelee`) or shoots; nothing when either is gone. */
    const strike = (attackerId: number, targetId: number, alwaysMelee: boolean): void => {
      const a = tracked.get(attackerId), t = tracked.get(targetId);
      if (a === undefined || t === undefined || attackerId === targetId) return;
      lastHit = { figureId: targetId, from: a.hex };
      const d = distance(a.hex, t.hex);
      if (alwaysMelee || d <= 1) push({ kind: 'lunge', figureId: attackerId, targetId, pose: pose(a), durationSec: PACING.LUNGE * 2 });
      else push({ kind: 'projectile', figureId: attackerId, targetId, distance: d, pose: pose(a), durationSec: PACING.PROJECTILE });
    };
    /** After the dice: the log line; a miss shows "Blocked" and pauses, a hit goes on to its FigureWounded (ShowHit). */
    const result = (targetId: number | null, w: number, log: string): void => {
      const miss = w === 0;
      push({
        kind: 'result', figureId: targetId, wounds: w, log, durationSec: miss ? PACING.WOUND_FLASH : 0,
        ...(miss ? { sound: 'knock' as const } : {}),
        ...(miss && targetId !== null && tracked.has(targetId) ? { float: { text: 'Blocked', color: BLOCKED_COLOR } } : {}),
      });
    };
    const combat = (title: string, attack: readonly DieFace[], defense: readonly DieFace[] | null, w: number, defenderId: number | null): void => {
      push({
        kind: 'dice', durationSec: 0,
        dice: {
          mode: 'combat', title, attack, defense: defense !== null && defense.length > 0 ? defense : null, wounds: w, defenderId,
          defenderMine: defenderId !== null && name.owns(ownerOf(defenderId)),
        },
      });
    };

    switch (e.type) {
      case 'FigureMoved': {
        const t = tracked.get(e.figureId);
        if (t === undefined || e.path.length === 0) break;
        push({ kind: 'anim', figureId: e.figureId, anim: 'walk', durationSec: 0 });
        if (t.flier) {
          // Rise above everything on the way, glide hex to hex, then settle onto the last hex.
          const over = [t.hex, ...e.path];
          push({ kind: 'glide', figureId: e.figureId, phase: 'up', to: t.hex, over, pose: pose(t), durationSec: PACING.HOP_PER_HEX });
          for (const h of e.path) {
            if (t.tail !== null) t.tail = t.hex;
            t.hex = h;
            push({ kind: 'glide', figureId: e.figureId, phase: 'across', to: h, over, pose: pose(t), durationSec: PACING.HOP_PER_HEX });
          }
          push({ kind: 'glide', figureId: e.figureId, phase: 'down', to: t.hex, over, pose: pose(t), durationSec: PACING.HOP_PER_HEX, sound: 'place' });
        } else {
          // One hop per hex, turning to face each hop; a large figure slides like a snake, its tail onto the hex its head left.
          for (const h of e.path) {
            const from = t.hex;
            const large = t.tail !== null;
            if (large) t.tail = from;
            t.hex = h;
            push({
              kind: 'hop', figureId: e.figureId, path: [from, h], tail: t.tail, facing: directionOf(from, h) ?? t.facing, large,
              durationSec: PACING.HOP_PER_HEX * (large ? LARGE_HOP_FACTOR : 1), sound: 'place',
            });
          }
        }
        push({ kind: 'anim', figureId: e.figureId, anim: 'idle', durationSec: 0 });
        break;
      }
      case 'FigureTurned': {
        const t = tracked.get(e.figureId);
        if (t === undefined) break;
        const pivot = e.tail !== null && t.tail !== null && !hexEq(e.tail, t.tail);
        t.facing = e.facing;
        if (e.tail !== null) t.tail = e.tail;
        push({ kind: 'turn', figureId: e.figureId, pose: pose(t), pivot, durationSec: PACING.TURN * (pivot ? 1.5 : 1) });
        break;
      }
      case 'ShrineClaimed':
        push({
          kind: 'shrine', figureId: e.figureId, durationSec: 0,
          log: `${capitalize(name.figure(e.figureId))} holds the ${shrineName(e.shrine)}.`, logColor: cssOf(shrineColor(e.shrine)),
        });
        break;
      case 'CofferOpened': {
        const what = cofferFaceName(e.face);
        const color = cofferColor(e.face);
        push({
          kind: 'coffer', figureId: e.figureId, at: e.at, shrine: shrineOf(e.face), durationSec: PACING.COFFER, sound: 'knock', flash: color,
          float: { text: capitalize(what), color },
          log: `${capitalize(name.figure(e.figureId))} breaks open a sealed coffer: ${what}.`, logColor: cssOf(color),
        });
        break;
      }
      case 'FiguresSwapped': {
        const a = tracked.get(e.figureId), b = tracked.get(e.otherId);
        const log = `${capitalize(name.figure(e.figureId))} and ${name.figure(e.otherId)} trade places.`;
        if (a === undefined || b === undefined) {
          push({ kind: 'log', durationSec: 0, log, logColor: cssOf(POWER_COLOR) });
          break;
        }
        a.hex = e.to;
        b.hex = e.from;
        push({
          kind: 'swap', figureId: e.figureId, otherId: e.otherId, pose: pose(a), otherPose: pose(b), durationSec: PACING.SWAP,
          flash: POWER_COLOR, log, logColor: cssOf(POWER_COLOR),
        });
        break;
      }
      case 'FigureBlinked': {
        const t = tracked.get(e.figureId);
        const log = `${capitalize(name.figure(e.figureId))} slips the chain and steps out elsewhere.`;
        if (t === undefined) break; // Godot plays (and logs) a blink only for a figure on the table
        t.hex = e.to;
        push({ kind: 'blink', figureId: e.figureId, pose: pose(t), durationSec: PACING.BLINK * 2, flash: POWER_COLOR, log, logColor: cssOf(POWER_COLOR) });
        break;
      }
      case 'FigureCarried': {
        const t = tracked.get(e.figureId);
        const log = `${capitalize(name.figure(e.carrierId))} carries ${name.figure(e.figureId)} along.`;
        if (t === undefined) break; // as Godot: no figure, no line
        t.hex = e.to;
        // It ends facing as its carrier does.
        t.facing = tracked.get(e.carrierId)?.facing ?? t.facing;
        push({ kind: 'carry', figureId: e.figureId, carrierId: e.carrierId, from: e.from, pose: pose(t), durationSec: PACING.CARRY * 3, log });
        break;
      }
      case 'FigureRaised': {
        const unit = before.units.get(e.unitId);
        const card = unit === undefined ? undefined : before.cards.get(unit.cardId);
        // It stands facing away from its raiser, as the rules stand it (specialAttacks: toward(raiser, target)).
        const raiser = tracked.get(e.raiserId);
        const facing = raiser === undefined ? 0 : toward(raiser.hex, e.at);
        tracked.set(e.figureId, {
          hex: e.at, tail: null, facing, owner: unit?.owner ?? 0, unitId: e.unitId,
          flier: card !== undefined && flies(card),
        });
        push({
          kind: 'raise', figureId: e.figureId, at: e.at, facing, durationSec: PACING.RAISE, sound: 'knock', flash: MEND_COLOR,
          float: { text: 'Risen', color: MEND_COLOR },
          log: `${capitalize(name.figure(e.raiserId))} calls a fallen figure back: ${name.figure(e.figureId)} stands again.`, logColor: cssOf(MEND_COLOR),
        });
        break;
      }
      case 'FigureHealed':
        push({
          kind: 'heal', figureId: e.figureId, durationSec: PACING.WOUND_FLASH, float: { text: `+${e.healed}`, color: MEND_COLOR },
          log: `${capitalize(name.figure(e.figureId))} heals ${wounds(e.healed)}.`, logColor: cssOf(MEND_COLOR),
        });
        break;
      case 'FigurePulled': {
        const t = tracked.get(e.figureId);
        const log = `${name.figure(e.figureId)} is dragged down.`;
        if (t === undefined) break; // as Godot: no figure, no line
        t.hex = e.to;
        push({ kind: 'pull', figureId: e.figureId, pose: pose(t), durationSec: PACING.PULL, log });
        break;
      }
      case 'AttackResolved': {
        const title = `${capitalize(name.figure(e.attackerId))} attacks ${name.figure(e.targetId)}`;
        strike(e.attackerId, e.targetId, false);
        combat(title, e.attackFaces, e.defenseFaces, e.wounds, e.targetId);
        result(e.targetId, e.wounds, `${title}: ${wounds(e.wounds)}.`);
        break;
      }
      case 'SpecialAttackResolved': {
        // The hit hexes light up and the attacker turns toward the aimed hex; then one attack roll against each figure
        // hit in turn. The wounds follow as their own events.
        const a = tracked.get(e.attackerId);
        push({
          kind: 'aim', figureId: a === undefined ? null : e.attackerId, toward: e.target, pose: a === undefined ? null : pose(a),
          area: e.area, durationSec: 0,
          log: `${capitalize(name.figure(e.attackerId))} uses ${e.abilityName}: ${e.hits.length} figure(s) caught.`,
        });
        if (e.hits.length === 0) combat(`${name.figure(e.attackerId)}: ${e.abilityName}`, e.attackFaces, null, 0, null);
        for (const hit of e.hits) {
          const title = `${e.abilityName} hits ${name.figure(hit.targetId)}`;
          combat(title, e.attackFaces, hit.defenseFaces, hit.wounds, hit.targetId);
          const miss = hit.wounds === 0 && tracked.has(hit.targetId);
          push({
            kind: 'result', figureId: hit.targetId, wounds: hit.wounds, durationSec: 0, log: `${title}: ${wounds(hit.wounds)}.`,
            ...(miss ? { float: { text: 'Blocked', color: BLOCKED_COLOR } } : {}),
          });
          if (a !== undefined) lastHit = { figureId: hit.targetId, from: a.hex };
        }
        push({
          kind: 'aim', figureId: a === undefined ? null : e.attackerId, toward: null, pose: a === undefined ? null : pose(a), area: null,
          durationSec: PACING.WOUND_FLASH,
        });
        break;
      }
      case 'OmenRolled': {
        const verdict = e.success ? 'it holds' : 'it fails';
        push({
          kind: 'omen', figureId: e.figureId, durationSec: 0, flash: OMEN_COLOR,
          float: { text: `Omen ${e.roll}`, color: e.success ? OMEN_COLOR : BLOCKED_COLOR },
          log: `${capitalize(name.figure(e.figureId))}'s ${e.abilityName}: the omen die shows ${e.roll} (needs ${e.needed}), ${verdict}.`,
          logColor: cssOf(OMEN_COLOR),
        });
        push({
          kind: 'dice', durationSec: 0,
          dice: { mode: 'omen', title: `${capitalize(name.figure(e.figureId))}: ${e.abilityName}`, value: e.roll, needed: e.needed, success: e.success },
        });
        break;
      }
      case 'DisengageStruck':
        strike(e.strikerId, e.moverId, true);
        combat(`${name.figure(e.strikerId)} strikes ${name.figure(e.moverId)} as it disengages`, e.faces, null, e.wounds, null);
        result(e.moverId, e.wounds, `Disengage strike by ${name.figure(e.strikerId)}: ${wounds(e.wounds)}.`);
        break;
      case 'SpiteStruck':
        strike(e.defenderId, e.attackerId, true);
        result(e.attackerId, e.wounds, `${name.figure(e.defenderId)} strikes back in spite: ${wounds(e.wounds)} to ${name.figure(e.attackerId)}.`);
        break;
      case 'TerrainWounded':
        push({
          kind: 'burn', figureId: e.figureId, durationSec: PACING.BURN, sound: 'hit', flash: BURN_COLOR,
          log: `${capitalize(name.figure(e.figureId))} is burned by lava.`, logColor: BURN_LOG,
        });
        break;
      case 'FigureFell':
        combat(`${name.figure(e.figureId)} falls ${e.levels} levels`, e.faces, null, e.wounds, null);
        result(e.figureId, e.wounds, `${name.figure(e.figureId)} lands hard after a ${e.levels}-level drop: ${wounds(e.wounds)}.`);
        break;
      case 'FigureWounded':
        push({
          kind: 'wound', figureId: e.figureId, durationSec: PACING.WOUND_FLASH, sound: 'hit', flash: WOUND_COLOR,
          float: { text: `-${e.wounds}`, color: WOUND_COLOR },
        });
        break;
      case 'FigureMended':
        push({
          kind: 'mend', figureId: e.figureId, durationSec: PACING.WOUND_FLASH, sound: 'knock', flash: MEND_COLOR,
          float: { text: `+${e.healed}`, color: MEND_COLOR },
          log: `${capitalize(name.figure(e.healerId))} mends ${name.figure(e.figureId)}: ${wounds(e.healed)} healed.`, logColor: cssOf(MEND_COLOR),
        });
        break;
      case 'FigureDestroyed': {
        if (!tracked.has(e.figureId)) break; // as Godot: no figure, no line
        const hit: { figureId: number; from: Hex } | null = lastHit;
        push({
          kind: 'topple', figureId: e.figureId, from: hit !== null && hit.figureId === e.figureId ? hit.from : null,
          durationSec: PACING.TOPPLE * 2, sound: 'wood', log: `${capitalize(name.figure(e.figureId))} is destroyed.`, logColor: DESTROYED_LOG,
        });
        tracked.delete(e.figureId);
        break;
      }
      case 'InitiativeRolled':
        // The line follows the roll (Godot logged it first, which told you the result before you rolled).
        push({
          kind: 'dice', durationSec: 0,
          dice: {
            mode: 'initiative', turnOrder: e.turnOrder, mine: me !== null && e.rolls.has(me),
            rolls: [...e.rolls].sort(([a], [b]) => a - b).map(([player, value]) => ({ player, value, name: name.player(player) })),
          },
        });
        push({ kind: 'log', durationSec: 0, log: `Initiative: ${e.turnOrder.map((p) => `${name.tag(p)} (${e.rolls.get(p)})`).join(', ')}` });
        break;
      case 'TurnStarted':
        push({ kind: 'log', durationSec: 0, log: `${name.tag(e.player)} reveals Order ${numeral(e.orderIndex)}.` });
        push({
          kind: 'banner', text: name.turnBanner(e.player, e.orderIndex, e.unitId), color: cssOf(playerColor(e.player)),
          reveal: { player: e.player, orderIndex: e.orderIndex, skipped: false, unitId: e.unitId }, durationSec: PACING.BANNER, sound: 'turn',
        });
        break;
      case 'TurnSkipped': {
        const whose = name.owns(e.player) ? 'Your' : `${name.player(e.player)}'s`;
        push({ kind: 'log', durationSec: 0, log: `${name.tag(e.player)}'s Order ${numeral(e.orderIndex)} is skipped.` });
        push({
          kind: 'banner', text: `${whose} Order ${numeral(e.orderIndex)} is skipped`, color: cssOf(playerColor(e.player)),
          reveal: { player: e.player, orderIndex: e.orderIndex, skipped: true, unitId: e.unitId }, durationSec: PACING.BANNER,
        });
        break;
      }
      case 'PlayerEliminated':
        push({ kind: 'log', durationSec: 0, log: `Player ${e.player + 1} is eliminated.`, logStrong: true });
        push({
          kind: 'banner', text: name.owns(e.player) ? 'You are eliminated' : `${name.player(e.player)} is eliminated`,
          color: cssOf(playerColor(e.player)), reveal: null, durationSec: PACING.BANNER,
        });
        break;
      case 'RoundEnded':
        push({ kind: 'log', durationSec: 0, log: `Round ${e.round} ends.`, logStrong: true });
        push({ kind: 'banner', text: `Round ${e.round} ends`, color: null, reveal: null, durationSec: PACING.BANNER });
        break;
      case 'GameEnded': {
        // Godot shows the result screen (and plays Victory or Defeat) here; the web table shows it as a banner first.
        const mine = me === null ? undefined : before.players.find((p) => p.id === me)?.team;
        const won = !e.isDraw && mine !== undefined && e.winningTeam === mine;
        const winners = before.players.filter((p) => p.team === e.winningTeam).map((p) => name.player(p.id));
        const text = e.isDraw ? 'Draw' : mine !== undefined ? (won ? 'Victory' : 'Defeat') : `${winners.join(' and ') || 'Nobody'} wins`;
        push({
          kind: 'banner', text, color: null, reveal: null, durationSec: PACING.BANNER, logStrong: true,
          ...(e.isDraw || mine === undefined ? {} : { sound: won ? 'victory' as const : 'defeat' as const }),
        });
        break;
      }
      case 'OrdersCommitted':
        break;
    }
    // Every event plays as at least one step, so playback can follow it (OrdersCommitted, a missing figure).
    if (steps.length === sizeBefore) push({ kind: 'log', durationSec: 0 });
  });
  return steps;
}
