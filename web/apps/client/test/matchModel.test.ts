import { describe, expect, it } from 'vitest';
import { type ClientMessage, type RoomConnection, type ServerMessage } from '@shackle/protocol';
import {
  type GameEvent, type GameState, DEFAULT_MATCH_RULES, apply, endActivation, moveFigure, viewFor,
} from '@shackle/rules';
import { allOrders, endUntilActive, three } from '../../../packages/rules/test/helpers/driver';
import { P, flat, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { loadGameData, mapById } from '../src/data';
import { MatchModel } from '../src/match/matchModel';
import { OrderDraft } from '../src/match/orders';
import { turnIntent } from '../src/match/turnIntent';
import { turnOverStep } from '../src/playback/timeline';
import { InlineAiRunner } from '../src/room/aiRunner';
import { LocalRoom } from '../src/room/localRoom';

/** A room the test drives by hand: it records what the model sends. */
class FakeRoom implements RoomConnection {
  readonly sent: ClientMessage[] = [];
  private handler: ((m: ServerMessage) => void) | null = null;
  send(m: ClientMessage): void { this.sent.push(m); }
  onMessage(h: (m: ServerMessage) => void): () => void { this.handler = h; return () => { this.handler = null; }; }
  close(): void {}
  emit(m: ServerMessage): void { this.handler?.(m); }
  match(view: GameState, events: readonly GameEvent[] = [], gameId = 7): void {
    this.emit({ kind: 'match', gameId, seat: 0, view, events });
  }
  commands(): ClientMessage[] { return this.sent.filter((m) => m.kind === 'command'); }
  acks(): number { return this.sent.filter((m) => m.kind === 'playbackDone').length; }
}

/** Seat 0 acting with Halveth (figure 1), as the full state. */
function acting(): GameState {
  let s = twoPlayer(1n, flat(14, 10));
  [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
  [s] = endUntilActive(s, P(0));
  return s;
}

function started(state: GameState): { room: FakeRoom; model: MatchModel } {
  const room = new FakeRoom();
  const model = new MatchModel(room);
  room.match(viewFor(state, 0));
  return { room, model };
}

describe('MatchModel', () => {
  it('shows the start at once and acks it', () => {
    const s = acting();
    const { room, model } = started(s);
    expect(model.view).toEqual(viewFor(s, 0));
    expect(model.seat).toBe(0);
    expect(model.queue).toEqual([]);
    expect(room.acks()).toBe(1);
    expect(model.canAct()).toBe(true);
  });

  it('ignores input while playback is running', () => {
    const s = acting();
    const { room, model } = started(s);
    const before = model.view;
    const dest = turnIntent(model.view!, 0, { kind: 'figure', figureId: 1 }, null).highlights.reachable[0]!;
    const r = apply(s, moveFigure(0, 1, dest));
    room.match(viewFor(r.state, 0), r.events);
    // The table keeps the view before the batch until its playback finishes.
    expect(model.view).toBe(before);
    expect(model.queue).toHaveLength(1);
    expect(model.queue[0]!.events).toEqual(r.events);
    expect(model.canAct()).toBe(false);
    model.select(1);
    expect(model.selection).toEqual({ kind: 'none' });
    model.click(1);
    model.click(dest);
    model.endActivation();
    model.hover(dest);
    expect(model.intent().click).toBeNull();
    expect(model.intent().highlights.reachable).toEqual([]);
    expect(room.commands()).toEqual([]);
    expect(room.acks()).toBe(1);
    model.playbackFinished();
    expect(model.view).toEqual(viewFor(r.state, 0));
    expect(room.acks()).toBe(2);
    expect(model.canAct()).toBe(true);
  });

  it('shows the refusal and keeps the board', () => {
    const s = acting();
    const { room, model } = started(s);
    const before = model.view;
    model.select(1);
    const dest = model.intent().highlights.reachable[0]!;
    model.click(dest);
    model.click(dest);
    expect(room.commands()).toHaveLength(1);
    expect(model.canAct()).toBe(false); // waiting for the answer
    model.click(dest);
    expect(room.commands()).toHaveLength(1);
    room.emit({ kind: 'refused', gameId: 7, error: 'That hex is taken.' });
    expect(model.refusal).toBe('That hex is taken.');
    expect(model.error).toBeNull();
    expect(model.selection).toEqual({ kind: 'none' });
    expect(model.view).toBe(before);
    expect(model.queue).toEqual([]);
    expect(model.canAct()).toBe(true);
    // The next action clears the message.
    model.select(1);
    expect(model.refusal).toBeNull();
  });

  it('shows a room error apart from a refusal', () => {
    const { room, model } = started(acting());
    room.emit({ kind: 'error', gameId: 7, message: 'the agent broke' });
    expect(model.error).toBe('the agent broke');
    expect(model.refusal).toBeNull();
  });

  it('end activation is always available on your activation', () => {
    const s = acting();
    const { room, model } = started(s);
    const tries: (() => void)[] = [
      () => {},
      () => model.select(1),
      () => { model.select(1); model.click(model.intent().highlights.reachable[0]!); },
    ];
    for (const set of tries) {
      model.select(null);
      set();
      expect(model.canEndActivation()).toBe(true);
    }
    model.endActivation();
    expect(room.commands()).toEqual([{ kind: 'command', gameId: 7, command: endActivation(0) }]);
    // Not on someone else's activation.
    const theirs = apply(s, endActivation(0));
    const other = started(theirs.state);
    expect(other.model.canEndActivation()).toBe(false);
    other.model.endActivation();
    expect(other.room.commands()).toEqual([]);
  });

  it("ending your activation marks the next batch, so playback first says your unit's turn is over", () => {
    const s = acting();
    const { room, model } = started(s);
    const unitId = s.current!.unitId;
    model.endActivation();
    const r = apply(s, endActivation(0));
    room.match(viewFor(r.state, 0), r.events);
    expect(model.queue[0]!.endedUnit).toBe(unitId);
    expect(turnOverStep(model.view!, 0, unitId)).toMatchObject({ kind: 'banner', text: "Warden Halveth's turn is over" });
    // a batch from someone else's command carries no mark
    room.match(viewFor(r.state, 0), []);
    expect(model.queue.at(-1)!.endedUnit).toBeUndefined();
  });

  it('a click on an enemy during orders does nothing', () => {
    const s = twoPlayer(1n, flat(14, 10));
    const { room, model } = started(s);
    expect(model.canAct()).toBe(true);
    const draft = model.orders!;
    model.click(6);
    model.click(s.figures.get(7)!.hex);
    expect(model.orders).toBe(draft);
    expect(room.commands()).toEqual([]);
    model.click(1);
    expect(model.orders!.slotsOnFigure(1)).toEqual([0]);
  });

  it('sends the orders only once all four are placed', () => {
    const s = twoPlayer(1n, flat(14, 10));
    const { room, model } = started(s);
    for (const id of [1, 2, 3]) model.click(id);
    expect(model.assignOrders(model.orders!)).toBe(false);
    expect(room.commands()).toEqual([]);
    model.click(1);
    expect(model.assignOrders(model.orders!)).toBe(true);
    expect(room.commands()).toEqual([{ kind: 'command', gameId: 7, command: model.orders!.toCommand() }]);
  });

  it('refused orders say why in the HUD and send nothing', () => {
    const s = twoPlayer(1n, flat(14, 10));
    const { room, model } = started(s);
    // A draft made against a view where figure 1 is in a unit the real view doesn't have.
    const v = model.view!;
    const f1 = v.figures.get(1)!;
    const ghost = { ...v.units.get(f1.unitId)!, id: '0:ghost' };
    const alt: GameState = { ...v, units: new Map(v.units).set(ghost.id, ghost), figures: new Map(v.figures).set(1, { ...f1, unitId: ghost.id }) };
    let draft = OrderDraft.empty(0);
    for (let slot = 0; slot < 4; slot++) draft = draft.placeOnUnit(alt, slot, ghost.id);
    expect(draft.toCommand()).not.toBeNull();
    expect(model.assignOrders(draft)).toBe(false);
    expect(room.commands()).toEqual([]);
    expect(model.refusal).toBe("'0:ghost' is not one of your units.");
  });

  it('starts over for a new game id', () => {
    const s = acting();
    const { room, model } = started(s);
    model.select(1);
    const fresh = twoPlayer(2n, flat(14, 10));
    room.match(viewFor(fresh, 0), [], 8);
    expect(model.view).toEqual(viewFor(fresh, 0));
    expect(model.selection).toEqual({ kind: 'none' });
    expect(model.orders).toEqual(OrderDraft.empty(0));
    // A late message for the old game is ignored.
    room.emit({ kind: 'refused', gameId: 7, error: 'old' });
    expect(model.refusal).toBeNull();
  });

  it('plays a whole match through LocalRoom', async () => {
    const data = loadGameData();
    const room = new LocalRoom({
      board: mapById('ridge').board, cards: data.cards, humanArmy: data.armies.get('ironbound')!.cardIds,
      opponents: 1, rules: DEFAULT_MATCH_RULES, seed: 5n, mapId: 'ridge',
    }, new InlineAiRunner(), { minThinkMs: 0, draftPickMs: 0 });
    const model = new MatchModel(room);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out')), 60_000);
      const step = (): void => {
        if (model.view?.phase === 'GameOver') { clearTimeout(timer); resolve(); return; }
        if (model.error !== null || model.refusal !== null) { clearTimeout(timer); reject(new Error(model.error ?? model.refusal!)); return; }
        if (model.queue.length > 0) { model.playbackFinished(); return; }
        if (!model.canAct()) return;
        if (model.view!.phase === 'AssignOrders') {
          let d = model.orders!;
          const mine = [...model.view!.figures.values()].find((f) => model.view!.units.get(f.unitId)!.owner === 0)!;
          while (!d.complete) d = d.placeOn(model.view!, mine.id);
          model.assignOrders(d);
        } else model.endActivation();
      };
      model.subscribe(() => queueMicrotask(step));
      queueMicrotask(step);
    });
    room.close();
  }, 120_000);
});
