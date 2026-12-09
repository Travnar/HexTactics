// @vitest-environment jsdom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { type Figure, type GameState, type Shrine, type UnitCard, boardWith, tileAt } from '@shackle/rules';
import { flat, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { FigureTable } from '../src/playback/adapters';
import { type FigureView } from '../src/table/figures';
import { TerrainGroup } from '../src/table/terrain';

/** A figure view that records what it was built for and what it played. */
type Fake = FigureView & { readonly built: { unitId: string; cardId: string; owner: string }; readonly played: string[]; gone: boolean };

function fakes(): { made: Fake[]; factory: (f: Figure, card: UnitCard) => FigureView } {
  const made: Fake[] = [];
  const factory = (f: Figure, card: UnitCard): FigureView => {
    const g = new THREE.Group() as unknown as Fake & { model: THREE.Group };
    Object.assign(g, {
      figureId: f.id, model: new THREE.Group(), speed: 1, large: f.tail !== null, height: 1, animated: true, deathSeconds: 1,
      built: { unitId: f.unitId, cardId: card.id, owner: '' }, played: [] as string[], gone: false,
      setPose: () => {}, faceToward: () => {}, flash: () => {}, setActive: () => {}, tick: () => {},
      play(anim: string) { (this as unknown as Fake).played.push(anim); },
      dispose() { (this as unknown as Fake).gone = true; (this as unknown as THREE.Group).removeFromParent(); },
    });
    made.push(g);
    return g;
  };
  return { made, factory };
}

function table(terrain: TerrainGroup | null = null) {
  const { made, factory } = fakes();
  const scene = { scene: new THREE.Scene(), terrain } as unknown as ConstructorParameters<typeof FigureTable>[0];
  return { made, figures: new FigureTable(scene, twoPlayer(1n, flat(14, 10)).cards, factory) };
}

/** Game B: figure `id` now belongs to a unit of the other seat (figure ids start at 1 in every game). */
function otherGame(s: GameState, id: number): GameState {
  const f = s.figures.get(id)!;
  const other = [...s.units.values()].find((u) => u.owner !== s.units.get(f.unitId)!.owner)!;
  return { ...s, figures: new Map(s.figures).set(id, { ...f, unitId: other.id }) };
}

describe('FigureTable', () => {
  it('a pointer on a figure picks the hex it stands on, not the hex behind it', () => {
    const s = twoPlayer(1n, flat(14, 10));
    const { figures } = table();
    figures.sync(s);
    const view = figures.views.get(2)!;
    const body = new THREE.Mesh();
    view.add(body);
    const hit = (object: THREE.Object3D) => ({ object, distance: 1, point: new THREE.Vector3() }) as THREE.Intersection;
    expect(figures.pickables().length).toBeGreaterThan(0);
    expect(figures.pickedHex([hit(body)])).toEqual(s.figures.get(2)!.hex);
    // a hit on something that isn't a figure, or on a figure taken off the table, picks nothing
    expect(figures.pickedHex([hit(new THREE.Mesh())])).toBeNull();
    figures.hide(2);
    expect(figures.pickedHex([hit(body)])).toBeNull();
  });

  it('terrain nearer along the ray than a figure hides it; a nearer figure wins', () => {
    const s = twoPlayer(1n, flat(14, 10));
    const { figures } = table();
    figures.sync(s);
    const body = new THREE.Mesh();
    figures.views.get(2)!.add(body);
    const at = (distance: number) => [{ object: body, distance, point: new THREE.Vector3() } as THREE.Intersection];
    // a hill or raised column entered at distance 10, the figure behind it at 12: the terrain was clicked
    expect(figures.pickedHex(at(12), 10)).toBeNull();
    // the figure in front of the terrain at 8: its own hex
    expect(figures.pickedHex(at(8), 10)).toEqual(s.figures.get(2)!.hex);
  });

  it('builds a new view when a figure id comes back as another unit', () => {
    const a = twoPlayer(1n, flat(14, 10));
    const { made, figures } = table();
    figures.sync(a);
    const first = figures.views.get(1) as Fake;
    expect(first.built.unitId).toBe(a.figures.get(1)!.unitId);
    const b = otherGame(a, 1);
    figures.sync(b);
    const next = figures.views.get(1) as Fake;
    expect(next).not.toBe(first);
    expect(first.gone).toBe(true);
    expect(next.built.unitId).toBe(b.figures.get(1)!.unitId);
    // the other figures were left as they were
    expect(made.filter((v) => v.gone)).toEqual([first]);
  });

  it('builds every view afresh for a new game id', () => {
    const s = twoPlayer(1n, flat(14, 10));
    const { figures } = table();
    figures.sync(s, 7);
    const old = [...figures.views.values()];
    figures.sync(s, 7);
    expect([...figures.views.values()]).toEqual(old);
    figures.sync(s, 8);
    for (const v of figures.views.values()) expect(old).not.toContain(v);
    expect(old.every((v) => (v as Fake).gone)).toBe(true);
  });

  it('returns a figure that played its death to idle when it stands again', () => {
    const s = twoPlayer(1n, flat(14, 10));
    const { figures } = table();
    figures.sync(s);
    const v = figures.views.get(1) as Fake;
    figures.play(1, 'death');
    const f = s.figures.get(1)!;
    figures.setPose(1, { hex: f.hex, tail: f.tail, facing: f.facing });
    expect(v.played).toEqual(['death', 'idle']);
    // standing a living figure doesn't interrupt what it plays
    figures.play(1, 'walk');
    figures.setPose(1, { hex: f.hex, tail: f.tail, facing: f.facing });
    expect(v.played).toEqual(['death', 'idle', 'walk']);
  });

  it('shows the opened coffers again in a new game', () => {
    const { s, terrain } = cofferGame();
    const coffer = terrain.cofferAt(COFFER)!;
    const { figures } = table(terrain);
    figures.sync(s, 1);
    figures.openCoffer(COFFER, 'None');
    expect(coffer.visible).toBe(false);
    figures.sync(opened(s, 'None'), 1);
    expect(coffer.visible).toBe(false);
    figures.sync(s, 2);
    expect(coffer.visible).toBe(true);
  });

  it('a coffer whose stone makes a shrine shows the shrine, and a new game takes it away', () => {
    const { s, terrain } = cofferGame();
    const { figures } = table(terrain);
    figures.sync(s, 1);
    expect(terrain.getObjectByName(`Shrine_${COFFER.q}_${COFFER.r}`)).toBeUndefined();
    figures.openCoffer(COFFER, 'Ember');
    expect(terrain.getObjectByName(`Shrine_${COFFER.q}_${COFFER.r}`)).toBeDefined();
    expect(terrain.shrineAt(COFFER)).toBe('Ember');
    expect(terrain.cofferAt(COFFER)!.visible).toBe(false);
    // the view after the batch agrees, so the sync keeps it
    figures.sync(opened(s, 'Ember'), 1);
    expect(terrain.shrineAt(COFFER)).toBe('Ember');
    figures.sync(s, 2);
    expect(terrain.getObjectByName(`Shrine_${COFFER.q}_${COFFER.r}`)).toBeUndefined();
    expect(terrain.cofferAt(COFFER)!.visible).toBe(true);
  });

  it('a sync alone (a skipped batch) shows a shrine an opened coffer made', () => {
    const { s, terrain } = cofferGame();
    const { figures } = table(terrain);
    figures.sync(s, 1);
    figures.sync(opened(s, 'Iron'), 1);
    expect(terrain.shrineAt(COFFER)).toBe('Iron');
    expect(terrain.getObjectByName(`Shrine_${COFFER.q}_${COFFER.r}`)).toBeDefined();
    expect(terrain.cofferAt(COFFER)!.visible).toBe(false);
  });
});

const COFFER = { q: 4, r: 3 };

/** A two-player game on a board with one sealed coffer, and its built terrain. */
function cofferGame(): { s: GameState; terrain: TerrainGroup } {
  const board = flat(14, 10);
  const tile = tileAt(board, COFFER)!;
  const withCoffer = boardWith(board, { ...tile, coffer: true });
  const s = twoPlayer(1n, withCoffer);
  return { s: { ...s, board: withCoffer }, terrain: new TerrainGroup(withCoffer) };
}

/** `s` after the coffer broke open with a stone making `shrine`. */
function opened(s: GameState, shrine: Shrine): GameState {
  const tile = tileAt(s.board, COFFER)!;
  return { ...s, board: boardWith(s.board, { ...tile, coffer: false, shrine }) };
}
