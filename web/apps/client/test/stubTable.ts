// The MatchScreen's table kit without Three.js, for the jsdom app tests: playback drives a table that draws nothing.
import { DiceTray } from '../src/dice/diceTray';
import { type MatchTableKit, type SyncedTable } from '../src/match/matchTable';
import { type EffectHandle } from '../src/playback/player';

/** The table playback drives, with nothing drawn. */
export function nullTable(): SyncedTable {
  const effect: EffectHandle = { set() {}, remove() {} };
  const origin = { x: 0, y: 0, z: 0 };
  return {
    sync() {}, tick() {},
    top: () => origin, spot: () => origin, position: () => null, height: () => 1, yaw: () => null,
    moveTo() {}, setYaw() {}, faceToward() {}, setPose() {}, setScale() {}, tilt() {}, hide() {},
    animated: () => false, deathSeconds: () => 0, play() {}, flash() {},
    shot: () => effect, floatText: () => effect, highlight() {}, openCoffer() {}, raise: () => false, setSpeed() {},
  };
}

/** The MatchScreen's table kit without Three.js. */
export function stubTable(): MatchTableKit {
  return {
    table: nullTable(),
    dice: new DiceTray(null),
    element: document.createElement('div'),
    show() {},
    pick: () => ({ hex: null, facing: null }),
    onFrame: () => () => {},
    setPaused() {},
    frameBoard() {},
    dispose() {},
  };
}
