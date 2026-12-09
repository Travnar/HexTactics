import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { type Figure, type UnitCard, figure, hex } from '@shackle/rules';
import { loadGameData, mapById } from '../src/data';
import { ACTIVE_RING_PULSE } from '../src/playback/pacing';
import { FIGURE_SCALE, FigureView, KAYKIT_DIR, modelFor, notchAngle } from '../src/table/figures';
import { Highlights, facingArrowSpot } from '../src/table/highlights';
import { directionVector, hexToWorld, topCenter } from '../src/table/hexMath';
import { type VisualCatalog, playerColor, visualCatalog } from '../src/table/visualCatalog';

const here = dirname(fileURLToPath(import.meta.url));
const godotAssets = join(here, '..', '..', '..', '..', 'godot', 'assets');
/** The served copy (git-ignored; made by scripts/copy-assets.mjs at dev and build time). */
const servedKayKit = join(here, '..', 'public', 'assets', 'free', 'kaykit');
const copyAssets = readFileSync(join(here, '..', 'scripts', 'copy-assets.mjs'), 'utf8');
const data = loadGameData();
const card = (id: string): UnitCard => data.cards.get(id)!;
/** The catalog with every card on the generic primitive figure, so a test builds its figure at once, with no loading. */
const primitives: VisualCatalog = { ...visualCatalog, modelFor: (_id, kind) => ({ primitive: kind === 'Hero' ? 'hero' : 'squad' }) };

/** Every mesh under `root` whose name is `name`. */
function named(root: THREE.Object3D, name: string): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.name === name) found.push(o);
  });
  return found;
}

function worldOf(o: THREE.Object3D): THREE.Vector3 {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
}

describe('figure models', () => {
  it('every card in cards.json has a model and none is a generated file', () => {
    expect(data.cards.size).toBeGreaterThan(20);
    // The KayKit folder is served from public/assets/free, which copy-assets fills from godot/assets/free (never from
    // generated/). public/assets is git-ignored, so a clean checkout checks the Godot source and the copy rule; once
    // copied, the served file is checked too.
    expect(KAYKIT_DIR).toBe('assets/free/kaykit/');
    expect(copyAssets).toMatch(/FOLDERS = \[[^\]]*'free'/);
    expect(copyAssets).toMatch(/includes\('generated'\)[^\n]*return false/);
    const served = existsSync(servedKayKit);
    const looks = new Set<string>();
    for (const c of data.cards.values()) {
      const spec = modelFor(c.id, c.kind);
      if (c.id === 'ruinmaw') {
        expect(spec).toEqual({ primitive: 'ruinmaw' });
        continue;
      }
      expect('body' in spec, `${c.id} has a KayKit miniature`).toBe(true);
      if (!('body' in spec)) continue;
      looks.add(`${spec.body}|${spec.right}|${spec.left}`);
      for (const file of [spec.body, spec.right, spec.left]) {
        if (file === null) continue;
        expect(file, c.id).not.toMatch(/generated|[\\/]/i);
        expect(existsSync(join(godotAssets, 'free', 'kaykit', file)), `${c.id}: ${file} in godot/assets/free`).toBe(true);
        if (served) expect(existsSync(join(servedKayKit, file)), `${c.id}: ${file} served`).toBe(true);
      }
    }
    expect(looks.size, 'no two cards share a body and hand items').toBe(data.cards.size - 1);
  });

  it('linkward_guard uses the Knight with a round shield', () => {
    expect(modelFor('linkward_guard', 'Squad')).toEqual({ body: 'Knight.glb', right: 'sword_1handed.gltf', left: 'shield_round.gltf' });
  });

  it('ruinmaw is the primitive placeholder', () => {
    expect(modelFor('ruinmaw', 'Hero')).toEqual({ primitive: 'ruinmaw' });
  });

  it('keeps the six KayKit figures of SceneModels.cs, picks by role, and falls back to the generic figure', () => {
    expect(modelFor('warden_halveth', 'Hero')).toEqual({ body: 'Knight.glb', right: 'sword_1handed.gltf', left: 'shield_badge.gltf' });
    expect(modelFor('chainspeaker_orra', 'Hero')).toEqual({ body: 'Mage.glb', right: 'staff.gltf', left: null });
    expect(modelFor('gaol_sentinels', 'Squad')).toEqual({ body: 'Rogue.glb', right: 'sword_1handed.gltf', left: 'shield_round.gltf' });
    expect(modelFor('kesh_brokenchain', 'Hero')).toEqual({ body: 'Barbarian.glb', right: 'axe_2handed.gltf', left: null });
    expect(modelFor('vell_thornwise', 'Hero')).toEqual({ body: 'Rogue_Hooded.glb', right: 'dagger.gltf', left: 'dagger.gltf' });
    expect(modelFor('ashmark_skirmishers', 'Squad')).toEqual({ body: 'Ranger.glb', right: null, left: 'bow_withString.gltf' });
    // Every ranged card (range 3 or more) carries a bow or a staff.
    for (const c of data.cards.values()) {
      const spec = modelFor(c.id, c.kind);
      if (c.range >= 3 && 'body' in spec) expect([spec.right, spec.left].some((i) => i === 'bow_withString.gltf' || i === 'staff.gltf'), c.id).toBe(true);
    }
    expect(modelFor('no_such_card', 'Hero')).toEqual({ primitive: 'hero' });
    expect(modelFor('no_such_card', 'Squad')).toEqual({ primitive: 'squad' });
  });
});

describe('FigureView', () => {
  it('the facing notch points along the figure\'s facing for all six facings', () => {
    const view = new FigureView(figure(1, 'gallows_kite', hex(2, 1), 0), card('gallows_kite'), playerColor(0), primitives);
    for (let f = 0; f < 6; f++) {
      const d = directionVector(f);
      const yaw = notchAngle(f);
      expect(Math.sin(yaw)).toBeCloseTo(d.x, 6);
      expect(Math.cos(yaw)).toBeCloseTo(d.z, 6);

      view.setPose(hex(2, 1), null, f, 1.5);
      const at = hexToWorld(hex(2, 1));
      const notch = worldOf(named(view, 'FacingNotch')[0]!);
      const out = new THREE.Vector2(notch.x - at.x, notch.z - at.z);
      expect(out.length()).toBeGreaterThan(0.2);
      out.normalize();
      expect(out.x).toBeCloseTo(d.x, 5);
      expect(out.y).toBeCloseTo(d.z, 5);
      expect(view.position.y).toBe(1.5);
    }
    view.dispose();
  });

  it('stands on a base in its owner\'s color with a darker rim', () => {
    const owner = playerColor(1);
    const view = new FigureView(figure(3, 'rampart_hammers', hex(0, 0), 0), card('rampart_hammers'), owner, primitives);
    const top = (named(view, 'BaseTop')[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const rim = (named(view, 'BaseRim')[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const expected = new THREE.Color().setRGB(owner.r, owner.g, owner.b, THREE.SRGBColorSpace);
    expect(top.color.getHex()).toBe(expected.getHex());
    expect(rim.color.r + rim.color.g + rim.color.b).toBeLessThan(top.color.r + top.color.g + top.color.b);
    view.dispose();
  });

  it('a large figure stands on one oval base reaching across both its hexes', () => {
    const head = hex(3, 2), tail = hex(2, 2); // facing 0 (east): the tail is behind the head
    const f: Figure = figure(7, 'ruinmaw', head, 0, tail, 0);
    const view = new FigureView(f, card('ruinmaw'), playerColor(0));
    view.setPose(head, tail, 0, 1);
    const h = hexToWorld(head), t = hexToWorld(tail);
    expect(view.position.x).toBeCloseTo((h.x + t.x) / 2);
    expect(view.position.z).toBeCloseTo((h.z + t.z) / 2);
    view.updateMatrixWorld(true);
    const base = named(view, 'BaseTop')[0]!;
    const box = new THREE.Box3().setFromObject(base);
    expect(box.max.x - box.min.x).toBeGreaterThan(Math.hypot(h.x - t.x, h.z - t.z)); // longer than centre to centre
    expect(box.max.z - box.min.z).toBeLessThan(box.max.x - box.min.x);
    // The notch sits at the head's end, pointing the way it faces.
    const notch = worldOf(named(view, 'FacingNotch')[0]!);
    expect(notch.x).toBeGreaterThan(h.x);
    expect(named(view, 'Ruinmaw').length).toBe(1);
    view.dispose();
  });

  it('a failed KayKit load falls back to the generic figure, with its base sized to it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = { ...visualCatalog, KAYKIT_DIR: 'no/such/folder/' } as unknown as VisualCatalog;
    const view = new FigureView(figure(8, 'brannoc_unbowed', hex(0, 0), 0), card('brannoc_unbowed'), playerColor(0), missing);
    expect(view.radius).toBeCloseTo(0.38 * FIGURE_SCALE); // the KayKit hero's base, while loading
    view.flash({ r: 1, g: 0, b: 0, a: 1 }); // mid-flash when the fallback arrives
    await view.ready;
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    expect(view.animated).toBe(false);
    expect(view.radius).toBeCloseTo(0.36 * FIGURE_SCALE); // FigureModels.cs GenericHero, at the web's figure scale
    expect(view.height).toBeCloseTo((0.065 + 1.05) * FIGURE_SCALE);
    const top = named(view, 'BaseTop')[0] as THREE.Mesh;
    expect((top.geometry as THREE.CylinderGeometry).parameters.radiusTop).toBeCloseTo(0.36 * FIGURE_SCALE - 0.04);
    view.tick(10); // the flash has faded: every material is back to its own color, not the flash's
    const own = new THREE.Color().setRGB(playerColor(0).r, playerColor(0).g, playerColor(0).b, THREE.SRGBColorSpace);
    expect((top.material as THREE.MeshStandardMaterial).color.getHex()).toBe(own.getHex());
    view.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) expect(o.material.color.getHex()).not.toBe(0xff0000);
    });
    view.dispose();
  });

  it('flashes a color and fades back to its own colors', () => {
    const view = new FigureView(figure(4, 'gallows_kite', hex(0, 0), 0), card('gallows_kite'), playerColor(0), primitives);
    const top = (named(view, 'BaseTop')[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const own = top.color.getHex();
    view.flash({ r: 1, g: 0, b: 0, a: 1 });
    expect(top.color.getHex()).toBe(0xff0000);
    view.tick(10);
    expect(top.color.getHex()).toBe(own);
    view.dispose();
  });

  it('the active ring shows and pulses over ACTIVE_RING_PULSE', () => {
    const view = new FigureView(figure(5, 'gallows_kite', hex(0, 0), 0), card('gallows_kite'), playerColor(0), primitives);
    const ring = named(view, 'ActiveRing')[0]!;
    expect(ring.visible).toBe(false);
    view.setActive(true);
    expect(ring.visible).toBe(true);
    const scales: number[] = [];
    for (let i = 0; i < 12; i++) {
      view.tick(ACTIVE_RING_PULSE / 12);
      scales.push(ring.scale.x);
    }
    expect(Math.max(...scales) - Math.min(...scales)).toBeGreaterThan(0.05);
    view.setActive(false);
    expect(ring.visible).toBe(false);
    view.dispose();
  });
});

describe('Highlights', () => {
  const board = mapById('ridge').board;
  const someHexes = [...board.tiles.values()].slice(0, 6).map((t) => t.hex);
  const none = {
    selected: [], ready: [], reachable: [], path: [], facings: [], facingAt: null, facing: null, targets: [], los: null,
    specialTargets: [], area: [], carry: [], carried: [], setDown: [],
  };

  it('shows reachable hexes, the path, facing arrows and the line of sight, and clears them', () => {
    const hl = new Highlights(board);
    const [a, b] = [someHexes[0]!, someHexes[3]!];
    hl.show({ ...none, reachable: someHexes, path: someHexes.slice(0, 2), facings: [0, 2, 4], facingAt: a, facing: 2, los: [a, b] });
    expect(hl.litCount('reachable')).toBe(someHexes.length - 2);
    expect(hl.litCount('path')).toBe(2);
    expect(hl.litCount('arrow')).toBe(3);
    expect(hl.losColor()).toBe('clear');
    hl.show({ ...none, los: [a, b] }, { losClear: false });
    expect(hl.losColor()).toBe('blocked');
    expect(hl.litCount('reachable')).toBe(0);
    hl.clear();
    expect(hl.losColor()).toBe(null);
    expect(hl.litCount('arrow')).toBe(0);
    hl.dispose();
  });

  it('a facing arrow sits just past the edge it points through', () => {
    const at = someHexes[2]!;
    const top = topCenter(board, at);
    for (let f = 0; f < 6; f++) {
      const spot = facingArrowSpot(board, at, f);
      const d = directionVector(f);
      expect((spot.x - top.x) * d.x + (spot.z - top.z) * d.z).toBeCloseTo(1);
      expect(spot.y).toBeGreaterThan(top.y);
    }
  });

  it('tolerates targets and ready figures that are no longer in the view', () => {
    const hl = new Highlights(board);
    const figures = new Map<number, Figure>([[1, figure(1, 'x', someHexes[1]!, 0)]]);
    expect(() => hl.show({ ...none, targets: [1, 99], ready: [42] }, { figures })).not.toThrow();
    expect(hl.litCount('target')).toBe(1);
    hl.dispose();
  });
});
