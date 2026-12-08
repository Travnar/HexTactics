import { describe, expect, it } from 'vitest';
import { LAVA_PULSE_PERIOD } from '../src/playback/pacing';
import { LEVEL_HEIGHT, columnLayers, landTop } from '../src/table/hexMath';
import { columnGeometry, lavaGlow } from '../src/table/terrain';
import { BOULDER_STONE, LAVA_GLOW_MAX, LAVA_GLOW_MIN, TREE_NEEDLES, TREE_TRUNK, isStone, recolor } from '../src/table/visualCatalog';

describe('terrain', () => {
  it('a column has one dark seam per layer joint, at the columnLayers heights', () => {
    for (const height of [0, 1, 3, 6]) {
      const g = columnGeometry(height, false, 0.45);
      const pos = g.getAttribute('position');
      const col = g.getAttribute('color');
      const seamYs = new Set<string>();
      for (let i = 0; i < pos.count; i++) if (col.getX(i) < 0.5) seamYs.add(pos.getY(i).toFixed(4));
      expect([...seamYs].map(Number).sort((a, b) => a - b)).toEqual(columnLayers(height).map((y) => Number(y.toFixed(4))));
      let top = 0;
      for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
      expect(top).toBeCloseTo(landTop(height));
      expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1]);
    }
    expect(columnGeometry(2, true).groups.map((x) => x.materialIndex)).toEqual([0, 1, 2]);
    expect(LEVEL_HEIGHT).toBe(0.5);
  });

  it('the lava glow pulses between LAVA_GLOW_MIN and LAVA_GLOW_MAX over LAVA_PULSE_PERIOD', () => {
    const samples = Array.from({ length: 101 }, (_, i) => lavaGlow((i / 100) * LAVA_PULSE_PERIOD));
    expect(Math.min(...samples)).toBeCloseTo(LAVA_GLOW_MIN, 3);
    expect(Math.max(...samples)).toBeCloseTo(LAVA_GLOW_MAX, 3);
    expect(lavaGlow(0.7)).toBeCloseTo(lavaGlow(0.7 + LAVA_PULSE_PERIOD));
  });

  it('recolors Kenney materials by name as SceneModels does', () => {
    expect(recolor('woodBarkDark', BOULDER_STONE, TREE_NEEDLES)).toBe(TREE_TRUNK);
    expect(recolor('leafsDark', BOULDER_STONE, TREE_NEEDLES)).toBe(TREE_NEEDLES);
    expect(recolor('grass', BOULDER_STONE, TREE_NEEDLES)).toBe(TREE_NEEDLES);
    expect(recolor('dirt', BOULDER_STONE, TREE_NEEDLES)).toBe(BOULDER_STONE);
    expect([isStone('dirt'), isStone('_defaultMat'), isStone('grass'), isStone('woodBarkDark')]).toEqual([true, true, false, false]);
  });
});
