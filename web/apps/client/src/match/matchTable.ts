// The 3D side of the match screen, behind one small interface so the screen (and its jsdom tests) never touch Three.js:
// the table and terrain, the figures playback drives, the turn highlights, the camera controls and the dice tray. The
// real kit builds them on a TableScene; tests pass a stub. The title backdrop (the board slowly circling behind the
// menus) lives here too, for the same reason.
import { type Board, type GameState, type Hex, type UnitCard } from '@shackle/rules';
import { DiceTray } from '../dice/diceTray';
import { FigureTable } from '../playback/adapters';
import { TITLE_ORBIT_DEGREES_PER_SECOND } from '../playback/pacing';
import { type TableActor } from '../playback/player';
import { type EyeTarget, type FrameRect, attachCameraControls } from '../table/camera';
import { Highlights } from '../table/highlights';
import { TableScene } from '../table/scene';
import { type Highlights as HighlightSet } from './turnIntent';

/** The table playback drives, plus keeping it in step with the shown view. */
export interface SyncedTable extends TableActor {
  /** Stands every figure as `view` has it; a new game id rebuilds them all. */
  sync(view: GameState, gameId: number | null): void;
  /** Figure animations; 0 while paused. */
  tick(dt: number): void;
}

/** What the pointer is over: the hex under it, and a facing arrow if it is on one. */
export type TablePick = { readonly hex: Hex | null; readonly facing: number | null };

export interface MatchTableKit {
  readonly table: SyncedTable;
  readonly dice: DiceTray;
  /** Where the board's pointer events land (the canvas). */
  readonly element: HTMLElement;
  /** Lights the turn highlights (`turnIntent`), with the figures to find ready and target hexes by. */
  show(h: HighlightSet, figures: GameState['figures']): void;
  pick(clientX: number, clientY: number): TablePick;
  /** Runs `cb` every frame with the seconds since the last; returns a function that stops it. */
  onFrame(cb: (dt: number) => void): () => void;
  /** Holds the lava and the camera keys while the pause menu is up. */
  setPaused(paused: boolean): void;
  /** The free board area between the HUD, your cards and the side columns (`tableLayout().board`, page pixels): the
   * home view fits the board to it. */
  frameBoard(rect: FrameRect): void;
  dispose(): void;
}

export type TableKitSetup = {
  /** Fills with the board's canvas. */
  readonly host: HTMLElement;
  /** The HUD layer the dice tray's panel sits in. */
  readonly overlay: HTMLElement;
  readonly board: Board;
  readonly cards: ReadonlyMap<string, UnitCard>;
  /** Whose eyes E looks through. */
  readonly eyeTarget: EyeTarget;
};

export type TableFactory = (setup: TableKitSetup) => MatchTableKit;

/** The real table: a TableScene with figures, highlights, camera controls and a dice tray. */
export const threeTable: TableFactory = ({ host, overlay, board, cards, eyeTarget }) => {
  const scene = new TableScene(host);
  scene.setBoard(board);
  const figures = new FigureTable(scene, cards);
  const highlights = new Highlights(board);
  scene.scene.add(highlights);
  const controls = attachCameraControls(scene.rig, scene.renderer.domElement, eyeTarget);
  const dice = new DiceTray(overlay);
  if (dice.element) dice.element.style.zIndex = '20';
  const offControls = scene.onFrame((dt) => controls.tick(dt));
  return {
    table: figures,
    dice,
    element: scene.renderer.domElement,
    show: (h, f) => highlights.show(h, { figures: f, losClear: h.losClear ?? true }),
    pick: (x, y) => {
      const arrow = scene.intersect(x, y, highlights.arrows())[0];
      let facing: number | null = null;
      for (let o = arrow?.object ?? null; o !== null && facing === null; o = o.parent)
        if (typeof o.userData.facing === 'number') facing = o.userData.facing as number;
      // A figure under the pointer means its own hex, unless terrain is nearer along the ray (the figure is behind a
      // hill or a raised column); otherwise the board, whose ray alone finds the hex behind a tall figure.
      const ground = scene.pickHit(x, y);
      const onFigure = figures.pickedHex(scene.intersect(x, y, figures.pickables()), ground?.distance ?? Infinity);
      return { hex: onFigure ?? ground?.hex ?? null, facing };
    },
    onFrame: (cb) => scene.onFrame(cb),
    setPaused: (p) => {
      scene.paused = p;
      controls.enabled = !p;
    },
    frameBoard: (rect) => {
      const box = host.getBoundingClientRect();
      scene.rig.setFrame({ ...rect, left: rect.left - box.left, top: rect.top - box.top }, host.clientWidth, host.clientHeight);
    },
    dispose: () => {
      offControls();
      controls.dispose();
      dice.dispose();
      highlights.dispose();
      figures.dispose();
      scene.dispose();
    },
  };
};

/** The board circling slowly behind the title and menus (Godot's preview game behind the title screen). */
export type BackdropFactory = (host: HTMLElement, board: Board) => { dispose(): void };

export const threeBackdrop: BackdropFactory = (host, board) => {
  const scene = new TableScene(host);
  scene.setBoard(board);
  const off = scene.onFrame((dt) => {
    const p = scene.rig.pose;
    scene.rig.setPose({ ...p, yaw: p.yaw + TITLE_ORBIT_DEGREES_PER_SECOND * dt });
  });
  return { dispose: () => { off(); scene.dispose(); } };
};
