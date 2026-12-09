import { describe, expect, it } from 'vitest';
import { type ClientMessage, type RoomConnection, type ServerMessage } from '@shackle/protocol';
import {
  type DieFace, type Figure, type GameEvent, type GameState, type Hex, type PlayerId, DIRECTIONS, apply, assignOrders,
  cardOf, endActivation, flies, hexAdd, viewFor,
} from '@shackle/rules';
import { allOrders, doCmd, endUntilActive, three } from '../../../packages/rules/test/helpers/driver';
import { P, flat, place, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { type SoundId } from '../src/audio/soundBank';
import { MatchModel } from '../src/match/matchModel';
import { PACING } from '../src/playback/pacing';
import {
  type DiceActor, type EffectHandle, type HudActor, type SoundActor, type TableActor, Player, drivePlayback,
} from '../src/playback/player';
import { type Pose, type Step, timeline } from '../src/playback/timeline';
import { topCenter } from '../src/table/hexMath';
import { hiddenMarkers, unitMarkers } from '../src/ui/cardMarkers';
import { type LogLine } from '../src/ui/Log';

type V3 = { x: number; y: number; z: number };

/** A table that only records: figures are points with a yaw. */
class FakeTable implements TableActor {
  readonly figures = new Map<number, { p: V3; yaw: number; pose: Pose | null; hidden: boolean; scale: number }>();
  readonly calls: string[] = [];
  speed = 1;
  area: readonly Hex[] | null = null;
  constructor(private readonly state: GameState) {
    for (const f of state.figures.values()) this.figures.set(f.id, { p: this.top(f.hex), yaw: 0, pose: null, hidden: false, scale: 1 });
  }
  top(h: Hex): V3 { return { ...topCenter(this.state.board, h) }; }
  spot(h: Hex, tail: Hex | null): V3 { return tail === null ? this.top(h) : this.top(h); }
  position(id: number): V3 | null { return this.figures.get(id)?.p ?? null; }
  height(): number { return 1; }
  yaw(id: number): number | null { return this.figures.get(id)?.yaw ?? null; }
  moveTo(id: number, p: V3): void { const f = this.figures.get(id); if (f) f.p = { ...p }; }
  setYaw(id: number, yaw: number): void { const f = this.figures.get(id); if (f) f.yaw = yaw; }
  faceToward(id: number): void { this.calls.push(`face ${id}`); }
  setPose(id: number, pose: Pose): void {
    const f = this.figures.get(id);
    if (!f) return;
    f.pose = pose;
    f.p = this.spot(pose.hex, pose.tail);
    f.scale = 1;
  }
  setScale(id: number, s: number): void { const f = this.figures.get(id); if (f) f.scale = s; }
  tilt(): void {}
  hide(id: number): void { this.calls.push(`hide ${id}`); const f = this.figures.get(id); if (f) f.hidden = true; }
  animated(): boolean { return false; }
  deathSeconds(): number { return 0; }
  play(id: number, anim: string): void { this.calls.push(`${anim} ${id}`); }
  flash(id: number): void { this.calls.push(`flash ${id}`); }
  shot(): EffectHandle { this.calls.push('shot'); return { set() {}, remove() {} }; }
  floatText(t: { text: string }): EffectHandle { this.calls.push(`float ${t.text}`); return { set() {}, remove() {} }; }
  highlight(area: readonly Hex[] | null): void { this.area = area; }
  openCoffer(): void {}
  raise(): boolean { return true; }
  setSpeed(s: number): void { this.speed = s; }
}

class FakeHud implements HudActor {
  readonly lines: LogLine[] = [];
  readonly banners: (string | null)[] = [];
  readonly reveals: string[] = [];
  log(line: LogLine): void { this.lines.push(line); }
  banner(text: string | null): void { this.banners.push(text); }
  reveal(player: PlayerId, orderIndex: number, skipped: boolean): void { this.reveals.push(`${player}:${orderIndex}${skipped ? ' skipped' : ''}`); }
}

/** A dice tray that holds each roll until the test lets it go (or `autoAdvance`/abort does). */
class FakeDice implements DiceActor {
  speed = 1;
  autoAdvance = false;
  readonly rolls: { kind: string; wait: boolean }[] = [];
  private pending: (() => void) | null = null;
  aborted = 0;
  rollCombat(_a: readonly DieFace[], _d: readonly DieFace[] | null, _c: unknown, wait: boolean): Promise<void> {
    this.rolls.push({ kind: 'combat', wait });
    return this.hold();
  }
  rollOmen(): Promise<void> { this.rolls.push({ kind: 'omen', wait: false }); return this.hold(); }
  rollInitiative(): Promise<void> { this.rolls.push({ kind: 'initiative', wait: !this.autoAdvance }); return this.hold(); }
  abort(): void { this.aborted++; this.release(); }
  release(): void { const p = this.pending; this.pending = null; p?.(); }
  get waiting(): boolean { return this.pending !== null; }
  private hold(): Promise<void> { return new Promise((done) => { this.pending = done; }); }
}

class FakeSound implements SoundActor {
  readonly played: SoundId[] = [];
  play(id: SoundId): void { this.played.push(id); }
}

class FakeRoom implements RoomConnection {
  readonly sent: ClientMessage[] = [];
  private handler: ((m: ServerMessage) => void) | null = null;
  send(m: ClientMessage): void { this.sent.push(m); }
  onMessage(h: (m: ServerMessage) => void): () => void { this.handler = h; return () => { this.handler = null; }; }
  close(): void {}
  match(view: GameState, events: readonly GameEvent[] = [], gameId = 7): void {
    this.handler?.({ kind: 'match', gameId, seat: 0, view, events });
  }
  acks(gameId = 7): number { return this.sent.filter((m) => m.kind === 'playbackDone' && m.gameId === gameId).length; }
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Ticks the player in `dt` steps until `done` or `limit` seconds of game time pass. */
async function runFor(player: Player, seconds: number, dt = 0.01): Promise<void> {
  for (let t = 0; t < seconds; t += dt) {
    player.tick(dt);
    await flush();
  }
}

function setUp(): { s: GameState; mine: Figure; theirs: Figure } {
  let s = twoPlayer(1n, flat(14, 10));
  const walker = (p: number): Figure =>
    [...s.figures.values()].find((f) => s.units.get(f.unitId)!.owner === P(p) && f.tail === null && !flies(cardOf(s, f)))!;
  const a = walker(0), b = walker(1);
  s = place(s, a.id, 5, 4);
  s = place(s, b.id, hexAdd(s.figures.get(a.id)!.hex, DIRECTIONS[0]!));
  return { s, mine: s.figures.get(a.id)!, theirs: s.figures.get(b.id)! };
}

function actors(s: GameState) {
  return { table: new FakeTable(s), hud: new FakeHud(), dice: new FakeDice(), sound: new FakeSound() };
}

const away = (from: Hex, k: number): Hex => hexAdd(from, { q: -DIRECTIONS[0]!.q * k, r: -DIRECTIONS[0]!.r * k });

describe('Player', () => {
  it('hops a figure along its path on its own clock, with a step sound on each landing', async () => {
    const { s, mine } = setUp();
    const path = [away(mine.hex, 1), away(mine.hex, 2)];
    const a = actors(s);
    const player = new Player();
    let done = false;
    void player.run(timeline([{ type: 'FigureMoved', figureId: mine.id, path }], s, P(0)), a.table, a.hud, a.dice, a.sound)
      .then(() => { done = true; });
    expect(player.busy).toBe(true);
    await runFor(player, PACING.HOP_PER_HEX * 1.5);
    expect(done).toBe(false);
    expect(a.sound.played).toEqual(['place']);
    await runFor(player, PACING.HOP_PER_HEX);
    expect(done).toBe(true);
    expect(player.busy).toBe(false);
    expect(a.table.position(mine.id)).toEqual(a.table.top(path[1]!));
    expect(a.sound.played).toEqual(['place', 'place']);
    expect(a.table.calls).toEqual(expect.arrayContaining([`walk ${mine.id}`, `idle ${mine.id}`]));
  });

  it('an initiative roll you are not in (you are out of the game) throws and begins on its own', async () => {
    const { s } = setUp();
    const a = actors(s);
    const player = new Player({ interactive: true });
    const theirs: GameEvent = { type: 'InitiativeRolled', rolls: new Map([[P(1), 14], [P(2), 6]]), turnOrder: [P(1), P(2)] };
    let done = false;
    void player.run(timeline([theirs], s, P(0)), a.table, a.hud, a.dice, a.sound).then(() => { done = true; });
    await flush();
    expect(a.dice.rolls).toEqual([{ kind: 'initiative', wait: false }]);
    a.dice.release();
    await flush();
    expect(done).toBe(true);
    expect(a.dice.autoAdvance).toBe(false); // put back for the next roll
    // a roll you are in still waits for your Roll and Begin
    const yours: GameEvent = { type: 'InitiativeRolled', rolls: new Map([[P(0), 14], [P(1), 6]]), turnOrder: [P(0), P(1)] };
    void player.run(timeline([yours], s, P(0)), a.table, a.hud, a.dice, a.sound);
    await flush();
    expect(a.dice.rolls[1]).toEqual({ kind: 'initiative', wait: true });
    a.dice.release();
  });

  it('durations halve at game speed 2', async () => {
    const { s } = setUp();
    const a = actors(s);
    const player = new Player({ speed: 2 });
    let done = false;
    void player.run([{ kind: 'log', durationSec: 1, event: 0 }], a.table, a.hud, a.dice, a.sound).then(() => { done = true; });
    await runFor(player, 0.45, 0.05);
    expect(done).toBe(false);
    await runFor(player, 0.1, 0.05);
    expect(done).toBe(true);
  });

  it('pausing holds every timer and stops the dice and the figures', async () => {
    const { s } = setUp();
    const a = actors(s);
    const player = new Player();
    let done = false;
    void player.run([{ kind: 'log', durationSec: 0.2, event: 0 }], a.table, a.hud, a.dice, a.sound).then(() => { done = true; });
    player.paused = true;
    expect(a.dice.speed).toBe(0);
    expect(a.table.speed).toBe(0);
    await runFor(player, 1, 0.1);
    expect(done).toBe(false);
    player.paused = false;
    expect(a.dice.speed).toBe(1);
    await runFor(player, 0.3, 0.1);
    expect(done).toBe(true);
  });

  it('waits for your defense click when your figure defends, and never in autoplay', async () => {
    const { s, mine, theirs } = setUp();
    const attack: GameEvent = { type: 'AttackResolved', attackerId: theirs.id, targetId: mine.id, attackFaces: ['Blade'], defenseFaces: ['Shield'], wounds: 0 };
    for (const interactive of [true, false]) {
      const a = actors(s);
      const player = new Player({ interactive });
      void player.run(timeline([attack], s, P(0)), a.table, a.hud, a.dice, a.sound);
      await runFor(player, PACING.LUNGE * 3);
      expect(a.dice.rolls).toEqual([{ kind: 'combat', wait: interactive }]);
      expect(a.dice.autoAdvance).toBe(!interactive);
      player.cancel();
    }
    // the computer's own figure defending never waits
    const a = actors(s);
    const player = new Player({ interactive: true });
    void player.run(timeline([{ ...attack, attackerId: mine.id, targetId: theirs.id }], s, P(0)), a.table, a.hud, a.dice, a.sound);
    await runFor(player, PACING.LUNGE * 3);
    expect(a.dice.rolls).toEqual([{ kind: 'combat', wait: false }]);
  });

  it('skip finishes the batch at once: final poses, every log line, no more sounds', async () => {
    const { s, mine, theirs } = setUp();
    const events: GameEvent[] = [
      { type: 'FigureMoved', figureId: mine.id, path: [away(mine.hex, 1), away(mine.hex, 2)] },
      { type: 'FigureTurned', figureId: mine.id, facing: 0, tail: null },
      { type: 'AttackResolved', attackerId: theirs.id, targetId: mine.id, attackFaces: ['Blade'], defenseFaces: ['Blank'], wounds: 1 },
      { type: 'FigureWounded', figureId: mine.id, wounds: 1, remainingLife: 0 },
      { type: 'FigureDestroyed', figureId: mine.id },
    ];
    const steps = timeline(events, s, P(0));
    const a = actors(s);
    const player = new Player({ interactive: true });
    let done: boolean | null = null;
    void player.run(steps, a.table, a.hud, a.dice, a.sound).then((d) => { done = d; });
    await runFor(player, 0.05);
    const sounds = a.sound.played.length;
    player.skip();
    await flush();
    expect(done).toBe(true);
    expect(a.table.calls).toContain(`hide ${mine.id}`);
    expect(a.hud.lines.map((l) => l.text)).toEqual(steps.filter((x) => x.log).map((x) => x.log));
    expect(a.sound.played.length).toBe(sounds);
    expect(a.dice.rolls).toEqual([]);
  });

  it('skip while the tray waits for your defense aborts the roll and goes on', async () => {
    const { s, mine, theirs } = setUp();
    const a = actors(s);
    const player = new Player({ interactive: true });
    let done = false;
    void player.run(timeline([
      { type: 'AttackResolved', attackerId: theirs.id, targetId: mine.id, attackFaces: ['Blade'], defenseFaces: ['Shield'], wounds: 1 },
      { type: 'FigureWounded', figureId: mine.id, wounds: 1, remainingLife: 3 },
    ], s, P(0)), a.table, a.hud, a.dice, a.sound).then(() => { done = true; });
    await runFor(player, PACING.LUNGE * 3);
    expect(a.dice.waiting).toBe(true);
    player.skip();
    await flush();
    expect(a.dice.aborted).toBe(1);
    expect(done).toBe(true);
    expect(a.hud.lines.at(-1)!.text).toMatch(/: 1 wound\(s\)\.$/);
  });

  it('cancel drops the batch: the run ends unfinished and nothing more happens', async () => {
    const { s, mine } = setUp();
    const a = actors(s);
    const player = new Player();
    let done: boolean | null = null;
    void player.run(timeline([
      { type: 'FigureMoved', figureId: mine.id, path: [away(mine.hex, 1), away(mine.hex, 2), away(mine.hex, 3)] },
      { type: 'RoundEnded', round: 1 },
    ], s, P(0)), a.table, a.hud, a.dice, a.sound).then((d) => { done = d; });
    await runFor(player, 0.05);
    player.cancel();
    await flush();
    expect(done).toBe(false);
    const lines = a.hud.lines.length;
    await runFor(player, 2, 0.1);
    expect(a.hud.lines.length).toBe(lines);
    expect(player.busy).toBe(false);
  });

  it('shows a banner for its time and reveals the marker with it', async () => {
    const { s, mine } = setUp();
    const a = actors(s);
    const player = new Player();
    let done = false;
    void player.run(timeline([{ type: 'TurnStarted', player: P(0), orderIndex: 0, unitId: mine.unitId }], s, P(0)),
      a.table, a.hud, a.dice, a.sound).then(() => { done = true; });
    await flush();
    expect(a.hud.reveals).toEqual(['0:0']);
    expect(a.hud.banners).toEqual([expect.stringMatching(/^Your turn — Order I: /)]);
    expect(a.sound.played).toEqual(['turn']);
    await runFor(player, PACING.BANNER + 0.05, 0.05);
    expect(done).toBe(true);
    expect(a.hud.banners.at(-1)).toBeNull();
  });
});

describe('drivePlayback', () => {
  it("after you end an activation, a banner says your unit's turn is over before the next one plays", async () => {
    let s = twoPlayer(1n, flat(14, 10));
    [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
    [s] = endUntilActive(s, P(0));
    const room = new FakeRoom();
    const model = new MatchModel(room);
    const a = actors(s);
    const player = new Player({ interactive: true });
    const stop = drivePlayback(model, player, a, { me: () => 0 });
    room.match(viewFor(s, 0));
    model.endActivation();
    const r = apply(s, endActivation(0));
    room.match(viewFor(r.state, 0), r.events);
    await flush();
    expect(a.hud.banners[0]).toBe("Warden Halveth's turn is over");
    player.skip();
    await flush();
    stop();
  });

  it('plays each batch, then the model shows its view and acks it exactly once', async () => {
    const { s, mine } = setUp();
    const room = new FakeRoom();
    const model = new MatchModel(room, { spectator: true });
    const a = actors(s);
    const player = new Player();
    const shown: GameState[] = [];
    const stop = drivePlayback(model, player, a, { me: () => null, onShown: (v) => shown.push(v) });
    room.match(s);
    expect(room.acks()).toBe(1);
    const after = place(s, mine.id, away(mine.hex, 1));
    room.match(after, [{ type: 'FigureMoved', figureId: mine.id, path: [away(mine.hex, 1)] }]);
    expect(player.busy).toBe(true);
    expect(model.view).toBe(s);
    expect(room.acks()).toBe(1);
    await runFor(player, PACING.HOP_PER_HEX + 0.05);
    expect(model.view).toBe(after);
    expect(room.acks()).toBe(2);
    expect(shown.at(-1)).toBe(after);
    // a skipped batch is acked once too
    const later = place(after, mine.id, away(mine.hex, 3));
    room.match(later, [{ type: 'FigureMoved', figureId: mine.id, path: [away(mine.hex, 2), away(mine.hex, 3)] }]);
    player.skip();
    await flush();
    expect(model.view).toBe(later);
    expect(room.acks()).toBe(3);
    player.skip();
    await flush();
    expect(room.acks()).toBe(3);
    stop();
  });

  it('a new game cancels the old batch, which is never acked', async () => {
    const { s, mine } = setUp();
    const room = new FakeRoom();
    const model = new MatchModel(room, { spectator: true });
    const a = actors(s);
    const player = new Player();
    const stop = drivePlayback(model, player, a, { me: () => null });
    room.match(s, [], 7);
    room.match(place(s, mine.id, away(mine.hex, 1)), [{ type: 'FigureMoved', figureId: mine.id, path: [away(mine.hex, 1)] }], 7);
    expect(player.busy).toBe(true);
    room.match(s, [], 8);
    await flush();
    expect(player.busy).toBe(false);
    await runFor(player, 1, 0.1);
    expect(room.acks(7)).toBe(1);
    expect(room.acks(8)).toBe(1);
    expect(model.view).toBe(s);
    stop();
  });

  it('turns the order marker in step with the turn banner, before the batch ends', async () => {
    // Both seats give orders; the batch that starts the round carries the first TurnStarted.
    let s = twoPlayer(1n, flat(14, 10));
    [s] = doCmd(s, assignOrders(1, ['1:kesh_brokenchain', '1:kesh_brokenchain', '1:kesh_brokenchain']));
    const before = viewFor(s, 0);
    const [after, events] = doCmd(s, assignOrders(0, ['0:warden_halveth', '0:gaol_sentinels', '0:gaol_sentinels'], '0:chainspeaker_orra'));
    const room = new FakeRoom();
    const model = new MatchModel(room);
    const a = actors(before);
    const hud: HudActor = { log: () => {}, banner: () => {}, reveal: (p, i, skipped) => model.revealMarker(p, i, skipped) };
    const player = new Player({ interactive: true });
    const stop = drivePlayback(model, player, { ...a, hud }, { me: () => 0 });
    room.match(before);
    const draft = model.orders!.placeOnUnit(before, 0, '0:warden_halveth').placeOnUnit(before, 1, '0:gaol_sentinels')
      .placeOnUnit(before, 2, '0:gaol_sentinels').placeOnUnit(before, 3, '0:chainspeaker_orra');
    model.setOrders(draft);
    room.match(viewFor(after, 0), events);
    const first = events.find((e) => e.type === 'TurnStarted')!;
    expect(first.type === 'TurnStarted').toBe(true);
    const marker = (): string[] => unitMarkers(model.view!, 0, model.view!.units.get('0:warden_halveth')!, model.orders, () => '', model.reveals)
      .map((m) => `${m.face}:${m.state}`);
    expect(marker()).toEqual(['I:pending']);
    // let the initiative roll go and get to the banner
    for (let i = 0; i < 50 && model.reveals.length === 0; i++) { a.dice.release(); await runFor(player, 0.05); }
    expect(model.reveals).toEqual([{ player: (first as { player: PlayerId }).player, orderIndex: 0, skipped: false }]);
    // Your marker shows as playing; an opponent's comes off its face-down count.
    if ((first as { player: PlayerId }).player === 0) expect(marker()).toEqual(['I:playing']);
    else expect([hiddenMarkers(model.view!, 0, 1), hiddenMarkers(model.view!, 0, 1, model.reveals)]).toEqual([3, 2]);
    expect(model.queue.length).toBe(1);
    player.skip();
    await flush();
    expect(model.queue.length).toBe(0);
    expect(model.reveals).toEqual([]);
    stop();
  });
});
