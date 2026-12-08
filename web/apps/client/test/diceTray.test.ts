import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DieFace } from '@shackle/rules';
import { D6_NORMALS, D6_UPS, d20Shape, faceIndex } from '../src/dice/dieMath';
import { DiceTray, type FrameSource, rulesCounts } from '../src/dice/diceTray';
import { combatDieGeometry } from '../src/dice/dieView';
import { playerColor } from '../src/table/visualCatalog';

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Runs the tray's clock in 1/60 s steps for up to `seconds`, letting promises settle between frames. */
async function advance(tray: DiceTray, seconds: number, until: () => boolean = () => false): Promise<void> {
  for (let t = 0; t < seconds && !until(); t += 1 / 60) {
    tray.tick(1 / 60);
    await flush();
  }
}

function track(p: Promise<void>): { done: boolean } {
  const s = { done: false };
  void p.then(() => { s.done = true; });
  return s;
}

/** A frame source like requestAnimationFrame, firing each requested frame 1/60 s later on the next macrotask. */
function fakeFrames(): FrameSource & { readonly waiting: number } {
  let now = 0;
  let next = 0;
  const queued = new Set<number>();
  return {
    get waiting() { return queued.size; },
    now: () => now,
    request(step) {
      const id = ++next;
      queued.add(id);
      setImmediate(() => {
        if (!queued.delete(id)) return;
        now += 1000 / 60;
        step(now);
      });
      return id;
    },
    cancel(id) { queued.delete(id); },
  };
}

/** Lets the fake frames run until `done()` or about `seconds` of frames. */
async function settle(done: () => boolean, seconds = 10): Promise<void> {
  for (let i = 0; i < seconds * 60 && !done(); i++) await flush();
}

const v = (p: { x: number; y: number; z: number }): THREE.Vector3 => new THREE.Vector3(p.x, p.y, p.z);

describe('DiceTray', () => {
  it('lands every combat die on its rolled face and greys the faces that do not count', async () => {
    const tray = new DiceTray(null);
    let sounds = 0;
    tray.onSound = () => { sounds++; };
    const attack: DieFace[] = ['Blade', 'Shield', 'Crest', 'Blank'];
    const defense: DieFace[] = ['Shield', 'Blade'];
    const roll = track(tray.rollCombat(attack, defense, rulesCounts, false, { title: 'Warden attacks', wounds: 1 }));
    expect(tray.state).toMatchObject({ visible: true, mode: 'combat', title: 'Warden attacks' });
    await advance(tray, 10, () => roll.done);
    expect(roll.done).toBe(true);
    const dice = tray.dice;
    expect(dice.length).toBe(6);
    [...attack, ...defense].forEach((face, i) => expect(dice[i]!.faceUp()).toBe(faceIndex('combat', face)));
    expect(dice.map((d) => d.dim)).toEqual([false, true, false, true, false, true]);
    // Attack in the back row, defense in the front row.
    for (const d of dice.slice(0, 4)) expect(d.position.z).toBeCloseTo(-0.7);
    for (const d of dice.slice(4)) expect(d.position.z).toBeCloseTo(0.85);
    expect(tray.state).toMatchObject({ attackLine: 'Attack: 2 hits', defenseLine: 'Defense: 1 block', result: { text: '1 wound', tone: 'wounds' } });
    expect(tray.tally.combat).toEqual({ thrown: 6, wrong: 0 });
    expect(sounds).toBe(6);
  });

  it('shows an empty defense as no defense roll', async () => {
    const tray = new DiceTray(null);
    const roll = track(tray.rollCombat(['Blade'], [], rulesCounts, true, { wounds: 0 }));
    await advance(tray, 10, () => roll.done);
    expect(roll.done).toBe(true);
    expect(tray.state).toMatchObject({ defenseLine: 'No defense roll', result: { text: 'No damage' }, waiting: null });
  });

  it('holds the defense dice until Roll defense is pressed', async () => {
    const tray = new DiceTray(null);
    const roll = track(tray.rollCombat(['Blade', 'Blade'], ['Shield', 'Crest', 'Blank'], rulesCounts, true, { wounds: 0 }));
    await advance(tray, 5);
    expect(roll.done).toBe(false);
    expect(tray.state.waiting).toBe('roll');
    expect(tray.state.attackLine).toBe('Attack: 2 hits');
    expect(tray.tally.combat.thrown).toBe(2);
    // The defense dice shake in the hand, off the floor.
    for (const d of tray.dice.slice(2)) expect(d.position.y).toBeGreaterThan(0.8);
    expect(tray.pressBegin()).toBe(false);
    expect(tray.pressRoll()).toBe(true);
    expect(tray.pressRoll()).toBe(false);
    await advance(tray, 10, () => roll.done);
    expect(roll.done).toBe(true);
    expect(tray.state.defenseLine).toBe('Defense: 2 blocks');
    expect(tray.tally.combat).toEqual({ thrown: 5, wrong: 0 });
  });

  it('throws the omen d20 onto its number and shows the verdict', async () => {
    const tray = new DiceTray(null);
    const roll = track(tray.rollOmen(17, 12, { title: 'Seer: Omen', success: true }));
    expect(tray.state.attackLine).toBe('The omen die: needs 12 or more');
    await advance(tray, 10, () => roll.done);
    const die = tray.dice[0]!;
    expect(d20Shape().numbers[die.faceUp()]).toBe(17);
    expect(die.litFace).toBe(die.faceUp());
    expect(tray.state.result).toEqual({ text: '17: it holds', tone: 'omen' });
  });

  it('rolls initiative on Roll for initiative, then waits for Begin', async () => {
    const tray = new DiceTray(null);
    const rolls = [
      { player: 0, value: 4, color: playerColor(0) },
      { player: 1, value: 20, color: playerColor(1), name: 'Computer 1' },
      { player: 2, value: 11, color: playerColor(2) },
    ];
    const roll = track(tray.rollInitiative(rolls, { turnOrder: [1, 2, 0] }));
    await advance(tray, 3);
    expect(tray.state.waiting).toBe('roll');
    expect(tray.state.rows.map((r) => r.value)).toEqual(['–', '–', '–']);
    expect(tray.tally.d20.thrown).toBe(0);
    expect(tray.pressRoll()).toBe(true);
    await advance(tray, 10, () => tray.state.waiting === 'begin');
    expect(tray.state.rows.map((r) => `${r.name} ${r.value}`)).toEqual(['Player 1 4', 'Computer 1 20', 'Player 3 11']);
    expect(tray.state.order).toBe('Turn order: Computer 1, Player 3, Player 1');
    tray.dice.forEach((d, i) => expect(d20Shape().numbers[d.faceUp()]).toBe(rolls[i]!.value));
    expect(roll.done).toBe(false);
    expect(tray.pressBegin()).toBe(true);
    await flush();
    expect(roll.done).toBe(true);
    expect(tray.state.visible).toBe(false);
  });

  it('autoAdvance skips every wait', async () => {
    const tray = new DiceTray(null);
    tray.autoAdvance = true;
    const init = track(tray.rollInitiative([{ player: 0, value: 9, color: playerColor(0) }, { player: 1, value: 3, color: playerColor(1) }]));
    await advance(tray, 10, () => init.done);
    expect(init.done).toBe(true);
    const combat = track(tray.rollCombat(['Blade'], ['Shield'], rulesCounts, true));
    await advance(tray, 10, () => combat.done);
    expect(combat.done).toBe(true);
  });

  it('turning autoAdvance on presses a waiting button', async () => {
    const tray = new DiceTray(null);
    const roll = track(tray.rollCombat(['Blade'], ['Shield'], rulesCounts, true));
    await advance(tray, 3);
    expect(tray.state.waiting).toBe('roll');
    tray.autoAdvance = true;
    await advance(tray, 10, () => roll.done);
    expect(roll.done).toBe(true);
  });

  it('abort resolves the roll in progress and clears the tray', async () => {
    const tray = new DiceTray(null);
    const roll = track(tray.rollCombat(['Blade'], ['Shield'], rulesCounts, true, { wounds: 1 }));
    await advance(tray, 0.3);
    tray.abort();
    await flush();
    expect(roll.done).toBe(true);
    expect(tray.state.visible).toBe(false);
    expect(tray.dice.length).toBe(0);
    await advance(tray, 3);
    expect(tray.state.result).toBeNull();
  });

  it('a new roll drops the one still playing', async () => {
    const tray = new DiceTray(null);
    const first = track(tray.rollCombat(['Blade'], ['Shield'], rulesCounts, true));
    await advance(tray, 0.3);
    const second = track(tray.rollOmen(5, 10, { success: false }));
    await flush();
    expect(first.done).toBe(true);
    await advance(tray, 10, () => second.done);
    expect(tray.state).toMatchObject({ mode: 'omen', result: { text: '5: it fails' } });
    expect(tray.dice.length).toBe(1);
  });

  it('runs faster at a higher game speed', async () => {
    const timeAt = async (speed: number): Promise<number> => {
      const tray = new DiceTray(null);
      tray.speed = speed;
      const roll = track(tray.rollCombat(['Blade', 'Blade'], null, rulesCounts, false));
      let t = 0;
      while (!roll.done && t < 10) { tray.tick(1 / 60); t += 1 / 60; await flush(); }
      return t;
    };
    const slow = await timeAt(1);
    const fast = await timeAt(2);
    expect(fast).toBeLessThan(slow * 0.6);
  });

  it('a tray without WebGL still ticks itself and finishes every kind of roll', async () => {
    // No renderer, as when WebGL fails: the frame loop must run anyway, or every promise would hang.
    const frames = fakeFrames();
    const tray = new DiceTray(null, { frames });
    const combat = track(tray.rollCombat(['Blade', 'Crest'], ['Shield'], rulesCounts, false, { wounds: 1 }));
    await settle(() => combat.done);
    expect(combat.done).toBe(true);
    const defended = track(tray.rollCombat(['Blade'], ['Shield'], rulesCounts, true));
    await settle(() => tray.state.waiting === 'roll');
    expect(tray.pressRoll()).toBe(true);
    await settle(() => defended.done);
    expect(defended.done).toBe(true);
    const omen = track(tray.rollOmen(3, 10, { success: false }));
    await settle(() => omen.done);
    expect(omen.done).toBe(true);
    const init = track(tray.rollInitiative([{ player: 0, value: 7, color: playerColor(0) }, { player: 1, value: 2, color: playerColor(1) }]));
    await settle(() => tray.state.waiting === 'roll');
    tray.pressRoll();
    await settle(() => tray.state.waiting === 'begin');
    tray.pressBegin();
    await flush();
    expect(init.done).toBe(true);
    expect(tray.tally).toEqual({ combat: { thrown: 5, wrong: 0 }, d20: { thrown: 3, wrong: 0 } });
  });

  it('sleeps once nothing moves, shakes or waits, and wakes for the hand', async () => {
    const frames = fakeFrames();
    const tray = new DiceTray(null, { frames });
    const roll = track(tray.rollCombat(['Blade'], ['Shield'], rulesCounts, true, { wounds: 0 }));
    await settle(() => tray.state.waiting === 'roll');
    await flush();
    expect(frames.waiting).toBe(1); // the defense dice shake in the hand
    tray.pressRoll();
    await settle(() => roll.done);
    await flush();
    await flush();
    expect(tray.state.visible).toBe(true);
    expect(frames.waiting).toBe(0);
    tray.dispose();
    await flush();
    expect(frames.waiting).toBe(0);
  });

  it("the combat die's marks read the way D6_UPS says, unmirrored", () => {
    const g = combatDieGeometry();
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    const index = g.getIndex();
    expect(g.groups.length).toBe(6);
    g.groups.forEach((group, face) => {
      const up = new THREE.Vector3();
      const right = new THREE.Vector3();
      const outward = new THREE.Vector3();
      const normal = g.getAttribute('normal');
      for (let k = group.start; k < group.start + group.count; k++) {
        const i = index ? index.getX(k) : k;
        const p = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
        up.addScaledVector(p, uv.getY(i) - 0.5);
        right.addScaledVector(p, uv.getX(i) - 0.5);
        outward.add(new THREE.Vector3(normal.getX(i), normal.getY(i), normal.getZ(i)));
      }
      // Group i must be the face D6_NORMALS[i] says, or the marks would sit on the wrong sides.
      expect(outward.normalize().dot(v(D6_NORMALS[face]!)), `face ${face} normal`).toBeGreaterThan(0.99);
      const n = v(D6_NORMALS[face]!);
      const u = v(D6_UPS[face]!);
      expect(up.normalize().dot(u), `face ${face} up`).toBeGreaterThan(0.99);
      expect(right.normalize().dot(u.clone().cross(n)), `face ${face} right`).toBeGreaterThan(0.99);
    });
  });
});
