// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/preact';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Figure, type UnitCard } from '@shackle/rules';
import { loadGameData } from '../src/data';
import { type FigureView } from '../src/table/figures';
import { type PortraitRenderer, PortraitStudio, framePortrait, webGlPortraitRenderer } from '../src/table/portraits';
import { PortraitCardView } from '../src/ui/CardView';
import { PortraitContext } from '../src/ui/portraits';

afterEach(cleanup);

const cards = loadGameData().cards;
const hero = [...cards.values()].find((c) => c.kind === 'Hero' && c.size === 1)!;
const squad = [...cards.values()].find((c) => c.kind === 'Squad' && c.figureCount >= 3)!;

/** A renderer that counts its pictures, and views that are small boxes recording what was built and freed. */
function fakes() {
  const snaps: string[] = [];
  const renderer: PortraitRenderer & { disposed: boolean } = {
    disposed: false,
    snap: (scene, camera) => {
      const shown: string[] = [];
      scene.traverse((o) => { if (o.name.startsWith('Fake')) shown.push(o.name); });
      snaps.push(shown.join(','));
      expect(camera.position.length()).toBeGreaterThan(0);
      return Promise.resolve(`blob:portrait/${snaps.length}`);
    },
    dispose() { this.disposed = true; },
  };
  const built: { figure: Figure; card: UnitCard; disposed: boolean }[] = [];
  const makeView = (figure: Figure, card: UnitCard): FigureView => {
    const v = new THREE.Group() as unknown as FigureView & { model: THREE.Group };
    const record = { figure, card, disposed: false };
    built.push(record);
    v.name = `Fake${figure.id}`;
    v.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.2, 0.6).translate(0, 0.6, 0)));
    Object.assign(v, {
      ready: Promise.resolve(), radius: 0.4, height: 1.2, tick: () => {},
      dispose: () => { record.disposed = true; (v as unknown as THREE.Group).removeFromParent(); },
    });
    return v;
  };
  return { snaps, renderer, built, makeView };
}

describe('card portraits', () => {
  it('renders each card once per owner colour, and frees the figures at once', async () => {
    const f = fakes();
    const studio = new PortraitStudio({ renderer: () => f.renderer, makeView: f.makeView });
    expect(studio.cached(hero.id, 0)).toBeNull();
    const [a, b] = await Promise.all([studio.portrait(hero, 0), studio.portrait(hero, 0)]);
    expect(a).toBe('blob:portrait/1');
    expect(b).toBe(a);
    expect(await studio.portrait(hero, 0)).toBe(a);
    expect(studio.cached(hero.id, 0)).toBe(a);
    expect(f.snaps).toHaveLength(1);
    // another owner is another colour: a second picture
    expect(await studio.portrait(hero, 1)).toBe('blob:portrait/2');
    expect(f.built.every((x) => x.disposed)).toBe(true);
    // a squad shows a few of its figures
    await studio.portrait(squad, 0);
    expect(f.snaps[2]!.split(',')).toHaveLength(3);
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    studio.dispose();
    expect(f.renderer.disposed).toBe(true);
    expect(revoke.mock.calls.map((c) => c[0]).sort()).toEqual(['blob:portrait/1', 'blob:portrait/2', 'blob:portrait/3']);
    revoke.mockRestore();
  });

  it('without WebGL it quietly gives no picture, and the card keeps its shade', async () => {
    const error = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn');
    expect(webGlPortraitRenderer()).toBeNull(); // jsdom has no WebGL
    const f = fakes();
    const studio = new PortraitStudio({ makeView: f.makeView });
    expect(await studio.portrait(hero, 0)).toBeNull();
    expect(f.built).toEqual([]);
    const { container } = render(
      <PortraitContext.Provider value={studio}>
        <PortraitCardView card={hero} owner={0} size="small" life={[hero.life, hero.life]} wounds={0} figures={[1, 1]}
          markers={[]} active={false} fallen={false} />
      </PortraitContext.Provider>,
    );
    await Promise.resolve();
    const art = (container.querySelector('.card') as HTMLElement).style.getPropertyValue('--art');
    expect(art).toMatch(/^radial-gradient/);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    studio.dispose();
  });

  it('a card shows its portrait over the shade once it is made', async () => {
    const f = fakes();
    const studio = new PortraitStudio({ renderer: () => f.renderer, makeView: f.makeView });
    const { container } = render(
      <PortraitContext.Provider value={studio}>
        <PortraitCardView card={hero} owner={1} size="large" life={[hero.life, hero.life]} wounds={0} figures={[1, 1]}
          markers={[]} active={false} fallen={false} />
      </PortraitContext.Provider>,
    );
    const art = (): string => (container.querySelector('.card') as HTMLElement).style.getPropertyValue('--art');
    await waitFor(() => expect(art()).toContain('url("blob:portrait/1")'));
    expect(art()).toContain('radial-gradient');
    studio.dispose();
  });

  it('frames the figure from a three-quarter view at chest height, all of it in the picture', () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 2, 0.8).translate(0, 1, 0)));
    const camera = new THREE.PerspectiveCamera();
    framePortrait(group, camera);
    const toCamera = camera.position.clone().setY(0).normalize();
    expect(Math.abs(toCamera.x)).toBeGreaterThan(0.3); // off to one side, not straight on
    expect(camera.position.y).toBeGreaterThan(1);
    expect(camera.position.y).toBeLessThan(2);
    camera.updateMatrixWorld(true);
    for (const corner of [[-0.4, 0, -0.4], [0.4, 2, 0.4], [-0.4, 2, 0.4], [0.4, 0, -0.4]] as const) {
      const p = new THREE.Vector3(...corner).project(camera);
      expect(Math.abs(p.x)).toBeLessThan(1);
      expect(Math.abs(p.y)).toBeLessThan(1);
    }
  });
});
