// The match screen's words that depend on what the human is doing (Godot HumanTurnController, MovePreviewController and
// OrderMarkers): the HUD hint, the move panel's line, and what an aimed special attack or power would do. Pure.
import {
  type GameState, type PlayerId, ABILITY_IDS, areEnemies, burns, cardAbility, cardOf, carryMaxFigures, figureAt, flies,
  isPower, ownerOf, raiseFrom,
} from '@shackle/rules';
import { type OrderDraft } from '../match/orders';
import { type Intent, type Selection } from '../match/turnIntent';
import { Naming } from '../playback/timeline';

export const ORDERS_HINT = 'Drag an order onto one of your cards, or pick one and click a card or figure.';
export const ORDERS_DONE_HINT = 'Every order is placed. Pick one up to move it, or confirm.';

/** The move panel's line (MovePreviewController.MoveText, the load and the facing prompt). */
export function moveText(view: GameState, me: PlayerId, intent: Intent, selection: Selection): string | null {
  const m = intent.move;
  if (m === null) return null;
  const naming = new Naming(view, me);
  const p = m.preview;
  const f = view.figures.get(p.figureId);
  let text = `Cost ${p.cost} of ${m.movePoints}`;
  for (const s of p.strikers) text += ` · disengage strike from ${naming.figure(s)}`;
  if (p.fallDice > 0) text += ` · hard landing: ${p.fallDice} fall ${p.fallDice === 1 ? 'die' : 'dice'}`;
  if (m.leapOnly) text += ' · uses Leap';
  if (f !== undefined && flies(cardOf(view, f))) text += ' · flying';
  if (!m.pinned || selection.kind !== 'move' || f === undefined) return text;
  const carry = cardAbility(cardOf(view, f), ABILITY_IDS.Carry);
  if (carry !== null && (intent.highlights.carry.length > 0 || selection.load.length > 0 || selection.loading !== null)) {
    if (selection.loading !== null)
      return `${text} · ${carry.name}: click a lit hex beside the destination to set ${naming.figure(selection.loading)} down.`;
    const max = carryMaxFigures(carry);
    const taking = selection.load.length === 0 ? '' : ` Taking ${selection.load.map((c) => naming.figure(c.figureId)).join(', ')}.`;
    text += selection.load.length >= max
      ? ` · ${carry.name}: ${selection.load.length} of ${max}.${taking}`
      : ` · ${carry.name}: ${selection.load.length} of ${max}. Click a lit figure beside ${naming.figure(f.id)} to take it along.${taking}`;
  }
  const facingChosen = intent.click !== null && intent.click.type === 'MoveFigure' && intent.click.facing !== null;
  return text + (facingChosen
    ? ' · Click to land facing this way.'
    : ' · Click an arrow to land facing that way, or the hex again to face the way it steps.');
}

/** The hint while aiming a special attack or power (HumanTurnController.ShowAim and PowerText). */
export function aimText(view: GameState, me: PlayerId, intent: Intent, selection: Selection): string | null {
  if (selection.kind !== 'aim') return null;
  const f = view.figures.get(selection.figureId);
  if (f === undefined) return null;
  const ability = cardAbility(cardOf(view, f), selection.abilityId);
  if (ability === null) return null;
  if (intent.highlights.area.length === 0) return `${ability.name}: click a lit hex to aim. Esc cancels.`;
  const tail = selection.pinned !== null ? ' Click again to use it, Esc to cancel.' : ' Click to aim here.';
  if (isPower(ability)) {
    const at = selection.pinned ?? intent.highlights.area[0]!;
    let what = `${ability.name}.`;
    if (ability.id === ABILITY_IDS.Exchange) {
      const other = figureAt(view, at);
      if (other !== null) what = `${ability.name}: trade places with ${cardOf(view, other).name}.`;
    } else if (ability.id === ABILITY_IDS.Blink) {
      what = `${ability.name}: stand here.${burns(view, f, at) ? ' The lava will burn.' : ''}`;
    } else if (ability.id === ABILITY_IDS.Raise) {
      const unitId = raiseFrom(view, f);
      const unit = unitId === null ? undefined : view.units.get(unitId);
      if (unit !== undefined) what = `${ability.name}: raise a fallen ${view.cards.get(unit.cardId)?.name ?? unit.cardId} figure here.`;
    }
    return what + tail;
  }
  const caught = intent.victims.map((id) => {
    const v = view.figures.get(id)!;
    return cardOf(view, v).name + (areEnemies(view, ownerOf(view, v), me) ? '' : ' (yours)');
  });
  const who = caught.length === 0 ? 'nobody' : caught.join(', ');
  return `${ability.name} would catch ${who}.${tail}`;
}

/** The HUD's hint line for the human. */
export function hint(
  view: GameState, me: PlayerId | null, canAct: boolean, orders: OrderDraft | null, intent: Intent, selection: Selection,
): string | null {
  if (me === null || !canAct) return null;
  if (view.phase === 'AssignOrders') return orders?.complete ? ORDERS_DONE_HINT : ORDERS_HINT;
  if (view.phase !== 'Turns') return null;
  const aim = aimText(view, me, intent, selection);
  if (aim !== null) return aim;
  if (selection.kind === 'none')
    return intent.highlights.ready.length > 0
      ? 'Your turn: click a highlighted figure to act with it.'
      : 'Nothing left to do: press End activation.';
  return null;
}
