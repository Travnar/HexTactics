// Where everything sits on the match screen, as a pure function of the window size and the number of seats. Your cards
// lie along the bottom edge with the order tray beside them; the other players' cards stand in narrower columns down the
// right side; the log and the large card share a column left of those; the HUD bar runs along the top of what is left.
// The open table in the middle ("board") is where the dice tray, the turn banner and the modal panels go. Rects are in
// CSS pixels from the top-left of the screen. Godot places these in Hud._Process; here one function does it all, so the
// screen can be checked at 1600×900 and 1280×720 without a browser.
import { TRAY_ASPECT, preferredTrayHeight } from '../dice/diceTray';

export type Rect = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

export type Layout = {
  readonly width: number;
  readonly height: number;
  readonly seats: number;
  /** The round and phase line, whose turn, the messages and the buttons. */
  readonly hud: Rect;
  /** The turn banner, near the top of the open table. */
  readonly banner: Rect;
  /** Your cards, along the bottom edge (room above the cards for the label and the active card's lift). */
  readonly yourRow: Rect;
  /** The order tray, beside your row. */
  readonly orderTray: Rect;
  /** One column per other player, in seat order, down the right side. */
  readonly others: readonly Rect[];
  /** The log, top of the side column. */
  readonly log: Rect;
  /** The large card, under the log. */
  readonly largeCard: Rect;
  /** The dice tray's panel, standing on your row in the middle of the open table. */
  readonly dice: Rect;
  /** The open table: between the HUD bar, your row and the side column. Only the dice, banner and modals go on it. */
  readonly board: Rect;
  /** The attack preview, centered on the open table (modal: shown alone). */
  readonly attack: Rect;
  /** The initiative panel around the dice tray's stage, centered on the open table (modal: shown alone). */
  readonly initiative: Rect;
  /** Card widths: your row's, the other players' (before they shrink to fit a long army), and the large card's. */
  readonly cards: { readonly yours: number; readonly others: number; readonly large: number };
};

const MARGIN = 12;
const GAP = 8;
const HUD_HEIGHT = 64;
const BANNER_HEIGHT = 56;
const BANNER_WIDTH = 560;
/** A column of the other players' cards is a card wide plus its padding. */
const COLUMN_PADDING = 16;
/** Above your cards: the "Your army" label; and the room the active card lifts into. */
export const ROW_LABEL = 22;
export const ACTIVE_LIFT = 16;
/** Height over width of a card: an upright 5 by 7 card (CardView.Aspect). */
export const CARD_ASPECT = 1.4;
/** The full card's width in Godot (CardView.FullWidth); the large card never grows past it. */
export const LARGE_CARD_WIDTH = 280;
const ORDER_TRAY_WIDTH = 260;
const ATTACK_WIDTH = 400;
const ATTACK_HEIGHT = 290;
const INITIATIVE_WIDTH = 400;
/** One initiative row; the initiative panel's title, buttons, turn order and padding. */
export const INITIATIVE_ROW = 28;
export const INITIATIVE_CHROME = 180;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const rect = (left: number, top: number, width: number, height: number): Rect =>
  ({ left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) });

/** The dice tray's stage height inside a panel `width` wide (the tray keeps its aspect). */
export function stageHeight(width: number): number {
  return Math.round((width - 24) / TRAY_ASPECT);
}

export function tableLayout(width: number, height: number, seats: number): Layout {
  const others = Math.max(0, seats - 1);
  // Your cards a little smaller on short screens so the board keeps its middle (CardTable.LayYourRow); others' smaller still.
  const yours = Math.round(clamp(height * 0.15, 96, 140));
  const small = Math.round(clamp(height * 0.09, 60, 84));
  const columnWidth = small + COLUMN_PADDING;

  const columns: Rect[] = [];
  let right = width - MARGIN; // the right edge of what is still free
  for (let i = others - 1; i >= 0; i--) {
    columns[i] = rect(right - columnWidth, MARGIN, columnWidth, height - 2 * MARGIN);
    right -= columnWidth + GAP;
  }

  const sideWidth = Math.round(clamp(width * 0.2, 250, 320));
  const sideLeft = right - sideWidth;
  const logHeight = Math.round(clamp(height * 0.22, 130, 200));
  const log = rect(sideLeft, MARGIN, sideWidth, logHeight);
  const largeTop = MARGIN + logHeight + GAP;
  const largeCard = rect(sideLeft, largeTop, sideWidth, height - MARGIN - largeTop);

  const mainLeft = MARGIN;
  const mainWidth = sideLeft - GAP - mainLeft;
  const hud = rect(mainLeft, MARGIN, mainWidth, HUD_HEIGHT);

  const rowHeight = Math.round(yours * CARD_ASPECT) + ROW_LABEL + ACTIVE_LIFT;
  const rowTop = height - MARGIN - rowHeight;
  const trayWidth = Math.min(ORDER_TRAY_WIDTH, Math.round(mainWidth * 0.4));
  const yourRow = rect(mainLeft, rowTop, mainWidth - trayWidth - GAP, rowHeight);
  const orderTray = rect(yourRow.left + yourRow.width + GAP, rowTop, trayWidth, rowHeight);

  const boardTop = hud.top + hud.height + GAP;
  const board = rect(mainLeft, boardTop, mainWidth, rowTop - GAP - boardTop);
  const banner = rect(mainLeft + (mainWidth - Math.min(BANNER_WIDTH, mainWidth)) / 2, boardTop, Math.min(BANNER_WIDTH, mainWidth), BANNER_HEIGHT);

  // The dice tray stands on your row, as wide as fits between the banner and the row, up to 420 px.
  const diceRoom = board.top + board.height - (banner.top + banner.height + GAP);
  let diceWidth = Math.round(clamp(mainWidth * 0.55, 320, 420));
  const extraRows = 20 * Math.max(0, seats - 2);
  while (diceWidth > 200 && preferredTrayHeight(diceWidth) + extraRows > diceRoom) diceWidth -= 10;
  const diceHeight = preferredTrayHeight(diceWidth) + extraRows;
  const dice = rect(mainLeft + (mainWidth - diceWidth) / 2, board.top + board.height - diceHeight, diceWidth, diceHeight);

  const center = (w: number, h: number): Rect => {
    const ww = Math.min(w, board.width);
    const hh = Math.min(h, board.height);
    return rect(board.left + (board.width - ww) / 2, board.top + (board.height - hh) / 2, ww, hh);
  };
  const initiativeHeight = stageHeight(INITIATIVE_WIDTH) + INITIATIVE_CHROME + INITIATIVE_ROW * seats;

  return {
    width, height, seats, hud, banner, yourRow, orderTray, others: columns, log, largeCard, dice, board,
    attack: center(ATTACK_WIDTH, ATTACK_HEIGHT),
    initiative: center(INITIATIVE_WIDTH, initiativeHeight),
    cards: { yours, others: small, large: Math.min(LARGE_CARD_WIDTH, sideWidth) },
  };
}
