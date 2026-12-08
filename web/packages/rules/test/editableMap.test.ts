import { describe, expect, it } from 'vitest';
import { type Tile, makeTile } from '../src/board';
import { MAX_HEIGHT, loadBoard } from '../src/boardLoader';
import { boardToJson } from '../src/boardWriter';
import { MAX_PLAYERS } from '../src/constants';
import { EditableMap, MAX_UNDO } from '../src/editableMap';
import { fromOffsetOddR, hex, hexKey, hexAdd } from '../src/hex';
import { mapProblems } from '../src/mapValidator';
import { ridge } from './helpers/testGames';

const H = fromOffsetOddR;

describe('EditableMapTests', () => {
  it('New_IsFlatGroundWithNoZones', () => {
    const map = EditableMap.create(8, 6);
    expect(map.tiles.size).toBe(48);
    for (const t of map.tiles.values()) {
      expect(t.height).toBe(0);
      expect(t.terrain).toBe('Ground');
      expect(t.feature).toBe('None');
    }
    expect(map.tiles.has(hexKey(H(0, 0)))).toBe(true);
    expect(map.tiles.has(hexKey(H(7, 5)))).toBe(true);
    expect(map.tiles.has(hexKey(H(8, 5)))).toBe(false);
    expect(map.toBoard().startZones).toEqual([]);
    expect(map.canUndo).toBe(false);
  });

  it.each([
    [5, 10],
    [10, 25],
  ])('New_RejectsSizesOutsideTheRange(%i, %i)', (width, height) => {
    expect(() => EditableMap.create(width, height)).toThrow(RangeError);
  });

  it('Edit_RaiseLowerClamp', () => {
    const map = EditableMap.create(6, 6);
    const h = H(2, 2);
    expect(map.lower(h)).toBe(false); // already 0
    expect(map.tiles.get(hexKey(h))!.height).toBe(0);
    for (let i = 0; i < MAX_HEIGHT; i++) expect(map.raise(h)).toBe(true);
    expect(map.tiles.get(hexKey(h))!.height).toBe(MAX_HEIGHT);
    expect(map.raise(h)).toBe(false); // clamped at the top
    expect(map.tiles.get(hexKey(h))!.height).toBe(MAX_HEIGHT);
    expect(map.lower(h)).toBe(true);
    expect(map.tiles.get(hexKey(h))!.height).toBe(MAX_HEIGHT - 1);
    expect(map.raise(H(40, 40))).toBe(false); // off the map
  });

  it('Edit_UndoRestores', () => {
    const map = EditableMap.create(6, 6);
    const a = H(1, 1);
    const b = H(3, 4);
    map.snapshot();
    map.raise(a);
    map.raise(a); // one stroke, two edits
    map.snapshot();
    map.setTerrain(b, 'Lava');
    map.setFeature(a, 'Tree');

    expect(map.undo()).toBe(true);
    expect(map.tiles.get(hexKey(b))!.terrain).toBe('Ground');
    expect(map.tiles.get(hexKey(a))!.feature).toBe('None');
    expect(map.tiles.get(hexKey(a))!.height).toBe(2);

    expect(map.undo()).toBe(true);
    expect(map.tiles.get(hexKey(a))!.height).toBe(0);
    expect(map.undo()).toBe(false);
    expect(map.canUndo).toBe(false);
  });

  it('Undo_SkipsSnapshotsWithNoEditAfterThem', () => {
    const map = EditableMap.create(6, 6);
    map.snapshot();
    map.raise(H(0, 0));
    map.snapshot(); // a stroke that changed nothing
    map.lower(H(5, 5));
    expect(map.undo()).toBe(true); // undoes the raise, not the empty stroke
    expect(map.tiles.get(hexKey(H(0, 0)))!.height).toBe(0);
    expect(map.canUndo).toBe(false);
  });

  it('Undo_KeepsAtMost50Steps', () => {
    const map = EditableMap.create(6, 6);
    for (let i = 0; i < 60; i++) {
      map.snapshot();
      map.setTerrain(H(0, 0), i % 2 === 0 ? 'Rock' : 'Ground');
    }
    let undos = 0;
    while (map.undo()) undos++;
    expect(undos).toBe(MAX_UNDO);
  });

  it('Revision_ChangesOnlyWhenTheMapChanges_AndUndoReturnsToIt', () => {
    const map = EditableMap.create(6, 6);
    const start = map.revision;
    map.setTerrain(H(0, 0), 'Ground'); // no change
    expect(map.revision).toBe(start);
    map.snapshot();
    map.setTerrain(H(0, 0), 'Ice');
    expect(map.revision).not.toBe(start);
    map.undo();
    expect(map.revision).toBe(start);
  });

  it('Zones_SetMoveAndErase', () => {
    const map = EditableMap.create(6, 6);
    expect(map.setZone(H(0, 0), 0)).toBe(true);
    expect(map.setZone(H(1, 0), 0)).toBe(true);
    expect(map.setZone(H(5, 5), 1)).toBe(true);
    expect(map.setZone(H(5, 5), 1)).toBe(false); // already there
    expect(map.zoneOf(H(5, 5))).toBe(1);

    expect(map.setZone(H(1, 0), 1)).toBe(true); // moves, so zones never overlap
    expect(map.toBoard().startZones[0]).toEqual([H(0, 0)]);
    expect(map.toBoard().startZones[1]).toEqual([H(5, 5), H(1, 0)]);

    expect(map.setZone(H(0, 0), null)).toBe(true);
    expect(map.zoneOf(H(0, 0))).toBeNull();
    expect(map.setZone(H(20, 20), 0)).toBe(false); // off the map
    expect(() => map.setZone(H(0, 0), MAX_PLAYERS)).toThrow(RangeError);
  });

  it('Zones_EmptyZonesInTheMiddleStay_TrailingOnesAreDropped', () => {
    const map = EditableMap.create(6, 6);
    map.setZone(H(0, 0), 2);
    const zones = map.toBoard().startZones;
    expect(zones.length).toBe(3);
    expect(zones[0]).toEqual([]);
    expect(zones[1]).toEqual([]);
    map.setZone(H(0, 0), null);
    expect(map.toBoard().startZones).toEqual([]);
  });

  it('FeatureOnAZoneHex_IsKept_AndTheValidatorReportsIt', () => {
    const map = EditableMap.create(8, 6);
    for (let c = 0; c < 4; c++) {
      map.setZone(H(c, 0), 0);
      map.setZone(H(c, 5), 1);
    }
    expect(mapProblems(map.toBoard())).toEqual([]);
    expect(map.setFeature(H(0, 0), 'Boulder')).toBe(true);
    expect(map.zoneOf(H(0, 0))).toBe(0);
    expect(mapProblems(map.toBoard())).toContain('Start zone 1 includes water, lava or a tree, boulder or mountain peak.');
  });

  it('AddAndRemoveHex', () => {
    const map = EditableMap.create(6, 6);
    const outside = H(6, 0);
    const has = (hs: readonly { q: number; r: number }[], h: { q: number; r: number }) => hs.some((x) => x.q === h.q && x.r === h.r);
    expect(has(map.edgeHexes(), outside)).toBe(true);
    expect(map.addHex(outside)).toBe(true);
    expect(map.addHex(outside)).toBe(false);
    expect(map.tiles.get(hexKey(outside))).toEqual(makeTile(outside, 0, 'Ground'));
    expect(has(map.edgeHexes(), outside)).toBe(false);

    map.setZone(H(2, 2), 0);
    expect(map.removeHex(H(2, 2))).toBe(true);
    expect(map.tiles.has(hexKey(H(2, 2)))).toBe(false);
    expect(map.zoneOf(H(2, 2))).toBeNull(); // removing a hex clears its zone
    expect(map.toBoard().startZones).toEqual([]);
    expect(has(map.edgeHexes(), H(2, 2))).toBe(true); // a hole can be filled again
    expect(map.removeHex(H(2, 2))).toBe(false);
  });

  it('EdgeHexes_OfAnEmptyMap_IsTheOrigin', () => {
    const map = EditableMap.create(6, 6);
    for (const t of [...map.tiles.values()]) map.removeHex(t.hex);
    expect(map.edgeHexes()).toEqual([hex(0, 0)]);
  });

  it('FromBoard_ToBoard_RoundTripsChainridge', () => {
    const r = ridge();
    const board = EditableMap.fromBoard(r).toBoard();
    expect(board.name).toBe(r.name);
    expect(board.tiles.size).toBe(r.tiles.size);
    for (const [key, t] of r.tiles) expect(board.tiles.get(key)).toEqual(t);
    expect(board.startZones.length).toBe(r.startZones.length);
    for (let i = 0; i < r.startZones.length; i++) expect(board.startZones[i]).toEqual(r.startZones[i]);
  });

  it('FromBoard_IsACopy', () => {
    const r = ridge();
    const t0 = r.tiles.values().next().value as Tile;
    const map = EditableMap.fromBoard(r);
    map.setTerrain(t0.hex, t0.terrain === 'Lava' ? 'Ice' : 'Lava');
    expect(map.tiles.get(hexKey(t0.hex))!.terrain).not.toBe(r.tiles.get(hexKey(t0.hex))!.terrain);
  });

  it('Rebase_MatchesWhatTheWriterSaves_AndShiftsUndoToo', () => {
    const map = EditableMap.create(6, 6);
    map.snapshot();
    map.addHex(H(-1, -1)); // grows up and left, so the map no longer starts at (0,0)
    map.setZone(H(-1, -1), 0);
    map.raise(H(-1, -1));
    const before = map.toBoard();
    const saved = loadBoard(boardToJson(before));

    const shift = map.rebase();
    expect(shift).not.toEqual(hex(0, 0));
    const after = map.toBoard();
    expect(after.tiles.size).toBe(saved.tiles.size);
    for (const [key, t] of saved.tiles) expect(after.tiles.get(key)).toEqual(t);
    expect(after.startZones[0]).toEqual(saved.startZones[0]);
    for (const t of before.tiles.values()) expect(after.tiles.get(hexKey(hexAdd(t.hex, shift)))!.height).toBe(t.height);

    expect(map.undo()).toBe(true); // back to the plain 6x6, in the new coordinates
    expect(map.tiles.size).toBe(36);
    expect(map.tiles.has(hexKey(hexAdd(H(0, 0), shift)))).toBe(true);

    const normal = EditableMap.create(6, 6);
    expect(normal.rebase()).toEqual(hex(0, 0));
  });

  it('SetShrine_SetsAndClears_AndSurvivesToBoard', () => {
    const map = EditableMap.create(8, 8);
    const h = H(3, 3);
    expect(map.setShrine(h, 'Ember')).toBe(true);
    expect(map.setShrine(h, 'Ember')).toBe(false);
    expect(map.toBoard().tiles.get(hexKey(h))!.shrine).toBe('Ember');
    expect(map.setTerrain(h, 'Rock')).toBe(true);
    expect(map.tiles.get(hexKey(h))!.shrine).toBe('Ember'); // painting terrain keeps the shrine
    expect(map.setShrine(h, 'None')).toBe(true);
    expect(map.toBoard().tiles.get(hexKey(h))!.shrine).toBe('None');
  });

  it('[web] negative rows shift', () => {
    // A hex at offset (0,-3): minRow -3 is negative and odd, so the writer's parity step makes it -4 and the shift is
    // q = -minCol + trunc(-4 / 2) = -2, r = 4 (C# integer division truncates toward zero).
    const map = EditableMap.create(6, 6);
    const top = H(0, -3);
    expect(top).toEqual(hex(2, -3));
    map.addHex(top);
    map.setZone(top, 0);
    const shift = map.rebase();
    expect(shift).toEqual(hex(-2, 4));
    expect(map.tiles.has(hexKey(hex(0, 1)))).toBe(true); // the added hex lands on offset row 1, column 0
    expect(map.zoneOf(hex(0, 1))).toBe(0);
    expect(map.tiles.has(hexKey(hexAdd(H(0, 0), shift)))).toBe(true);
    // and the result is what the writer saves
    const saved = loadBoard(boardToJson(map.toBoard()));
    expect(saved.tiles.size).toBe(37);
    expect(saved.startZones[0]).toEqual([hex(0, 1)]);
  });
});
