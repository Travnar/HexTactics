import { describe, expect, it } from 'vitest';
import { blades, DIE_FACES, rollDice, rollD20, shields, type DieFace } from '../src/dice';
import { nextInt, rng, type Rng } from '../src/rng';

describe('DiceTests', () => {
  it('Rng_SameSeed_SameSequence', () => {
    let a = rng(123n);
    let b = rng(123n);
    for (let i = 0; i < 100; i++) {
      let x: number, y: number;
      [x, a] = nextInt(a, 1000);
      [y, b] = nextInt(b, 1000);
      expect(x).toBe(y);
    }
  });

  it('Rng_DifferentSeeds_Differ', () => {
    const [x] = nextInt(rng(1n), 1_000_000);
    const [y] = nextInt(rng(2n), 1_000_000);
    expect(x).not.toBe(y);
  });

  it('Rng_NextInt_InRange', () => {
    let r = rng(7n);
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
      let v: number;
      [v, r] = nextInt(r, 6);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(5);
      seen.add(v);
    }
    expect(seen.size).toBe(6);
  });

  it('Roll_Distribution_IsRoughlyHalfBlades', () => {
    const [faces] = rollDice(rng(42n), 60_000);
    expect(faces.length).toBe(60_000);
    const b = blades(faces) / 60_000;
    const s = shields(faces) / 60_000;
    expect(b).toBeGreaterThanOrEqual(0.49);
    expect(b).toBeLessThanOrEqual(0.51);
    expect(s).toBeGreaterThanOrEqual(0.49);
    expect(s).toBeLessThanOrEqual(0.51);
  });

  it('Faces_MatchSpec', () => {
    expect(DIE_FACES).toEqual(['Blade', 'Blade', 'Shield', 'Shield', 'Crest', 'Blank']);
  });

  const sample: DieFace[] = ['Blade', 'Crest', 'Shield', 'Blank'];
  it('Blades_CountsCrest', () => expect(blades(sample)).toBe(2));
  it('Shields_CountsCrest', () => expect(shields(sample)).toBe(2));

  it('RollD20_InRange_1To20', () => {
    let r = rng(9n);
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i++) {
      let v: number;
      [v, r] = rollD20(r);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(20);
      seen.add(v);
    }
    expect(seen.size).toBe(20);
  });

  it('Roll_Zero_IsEmpty', () => {
    const r: Rng = rng(5n);
    const [faces, next] = rollDice(r, 0);
    expect(faces).toEqual([]);
    expect(next).toEqual(r);
  });
});
