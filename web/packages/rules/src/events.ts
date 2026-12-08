// Ported from src/Tactics.Rules/Events.cs. Something that happened, in order; the view animates from these.
// Each C# record is a union member whose `type` is the record name; fields are the C# properties in camelCase.
import type { CofferFace, PlayerId, Shrine, Terrain, TeamId } from './board';
import type { DieFace } from './dice';
import type { GameState } from './gameState';
import type { Hex } from './hex';

export type OrdersCommitted = { readonly type: 'OrdersCommitted'; readonly player: PlayerId };

/** First d20 roll per player, and the resulting turn order (tied players re-rolled among themselves). */
export type InitiativeRolled = {
  readonly type: 'InitiativeRolled';
  readonly rolls: ReadonlyMap<PlayerId, number>;
  readonly turnOrder: readonly PlayerId[];
};

export type TurnStarted = { readonly type: 'TurnStarted'; readonly player: PlayerId; readonly orderIndex: number; readonly unitId: string };

export type TurnSkipped = { readonly type: 'TurnSkipped'; readonly player: PlayerId; readonly orderIndex: number; readonly unitId: string };

export type FigureMoved = { readonly type: 'FigureMoved'; readonly figureId: number; readonly path: readonly Hex[] };

/** A figure now faces `facing` (after every completed move, and on a turn in place); `tail` is a large figure's tail after it. */
export type FigureTurned = { readonly type: 'FigureTurned'; readonly figureId: number; readonly facing: number; readonly tail: Hex | null };

/** A defender with Spite blocked more than it was hit in melee and wounded its attacker back. */
export type SpiteStruck = { readonly type: 'SpiteStruck'; readonly defenderId: number; readonly attackerId: number; readonly wounds: number };

export type DisengageStruck = {
  readonly type: 'DisengageStruck';
  readonly strikerId: number;
  readonly moverId: number;
  readonly faces: readonly DieFace[];
  readonly wounds: number;
};

export type AttackResolved = {
  readonly type: 'AttackResolved';
  readonly attackerId: number;
  readonly targetId: number;
  readonly attackFaces: readonly DieFace[];
  readonly defenseFaces: readonly DieFace[];
  readonly wounds: number;
};

/** A healer with Mend removed `healed` wounds from a friend beside it as its turn ended. */
export type FigureMended = {
  readonly type: 'FigureMended';
  readonly healerId: number;
  readonly figureId: number;
  readonly healed: number;
  readonly remainingLife: number;
};

/** One figure hit by a special attack: its own defense roll, and the wounds the shared attack roll beat it by. (Not an event itself.) */
export type SpecialHit = { readonly targetId: number; readonly defenseFaces: readonly DieFace[]; readonly wounds: number };

/** An area attack: one attack roll against every figure in `area`. Each hit is followed by its (possibly warded) `FigureWounded`. */
export type SpecialAttackResolved = {
  readonly type: 'SpecialAttackResolved';
  readonly attackerId: number;
  readonly abilityId: string;
  readonly abilityName: string;
  readonly target: Hex;
  readonly area: readonly Hex[];
  readonly attackFaces: readonly DieFace[];
  readonly hits: readonly SpecialHit[];
};

/** A figure rolled the omen die for one of its abilities: `success` when `roll` reached `needed`. */
export type OmenRolled = {
  readonly type: 'OmenRolled';
  readonly figureId: number;
  readonly abilityId: string;
  readonly abilityName: string;
  readonly roll: number;
  readonly needed: number;
  readonly success: boolean;
};

export type FigureWounded = { readonly type: 'FigureWounded'; readonly figureId: number; readonly wounds: number; readonly remainingLife: number };

export type FigureDestroyed = { readonly type: 'FigureDestroyed'; readonly figureId: number };

/** The figure dropped `levels` levels in one step onto `at` and landed hard: it rolled fall dice with no defense. */
export type FigureFell = {
  readonly type: 'FigureFell';
  readonly figureId: number;
  readonly at: Hex;
  readonly levels: number;
  readonly faces: readonly DieFace[];
  readonly wounds: number;
};

/** The figure arrived on a shrine, so its team holds it. */
export type ShrineClaimed = { readonly type: 'ShrineClaimed'; readonly figureId: number; readonly at: Hex; readonly shrine: Shrine };

export type FigurePulled = { readonly type: 'FigurePulled'; readonly figureId: number; readonly from: Hex; readonly to: Hex };

/** The figure arrived on a sealed coffer and broke it open, showing `face`. */
export type CofferOpened = { readonly type: 'CofferOpened'; readonly figureId: number; readonly at: Hex; readonly face: CofferFace };

/** An Exchange: `figureId` and `otherId` traded hexes. */
export type FiguresSwapped = { readonly type: 'FiguresSwapped'; readonly figureId: number; readonly otherId: number; readonly from: Hex; readonly to: Hex };

/** A Blink: the figure left `from` and stood on `to` at once, passing nothing between. */
export type FigureBlinked = { readonly type: 'FigureBlinked'; readonly figureId: number; readonly from: Hex; readonly to: Hex };

/** A Raise: `raiserId` brought the fallen `figureId` of `unitId` back onto `at`. */
export type FigureRaised = { readonly type: 'FigureRaised'; readonly raiserId: number; readonly figureId: number; readonly unitId: string; readonly at: Hex };

/** A carried figure set down beside its carrier's destination, at the end of the carrier's move. */
export type FigureCarried = { readonly type: 'FigureCarried'; readonly carrierId: number; readonly figureId: number; readonly from: Hex; readonly to: Hex };

/** The figure healed `healed` wounds from a coffer's salve. */
export type FigureHealed = { readonly type: 'FigureHealed'; readonly figureId: number; readonly healed: number; readonly remainingLife: number };

/** The figure was hurt by the ground it stands on (lava). The wound itself follows as `FigureWounded`. */
export type TerrainWounded = { readonly type: 'TerrainWounded'; readonly figureId: number; readonly terrain: Terrain };

export type PlayerEliminated = { readonly type: 'PlayerEliminated'; readonly player: PlayerId };

export type RoundEnded = { readonly type: 'RoundEnded'; readonly round: number };

export type GameEnded = { readonly type: 'GameEnded'; readonly winningTeam: TeamId | null; readonly isDraw: boolean };

export type GameEvent =
  | OrdersCommitted | InitiativeRolled | TurnStarted | TurnSkipped | FigureMoved | FigureTurned | SpiteStruck
  | DisengageStruck | AttackResolved | FigureMended | SpecialAttackResolved | OmenRolled | FigureWounded
  | FigureDestroyed | FigureFell | ShrineClaimed | FigurePulled | CofferOpened | FiguresSwapped | FigureBlinked
  | FigureRaised | FigureCarried | FigureHealed | TerrainWounded | PlayerEliminated | RoundEnded | GameEnded;

export type ApplyResult = {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
  readonly ok: boolean;
  readonly error: string | null;
};
