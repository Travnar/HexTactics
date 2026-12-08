// Ported from src/Tactics.Rules/Dice.cs. The Shackle die: a custom d6 used for both attack and defense.
import { INITIATIVE_DIE_SIDES } from './constants';
import { nextInt, type Rng } from './rng';

export type DieFace = 'Blade' | 'Shield' | 'Crest' | 'Blank';

export const DIE_FACES: readonly DieFace[] = ['Blade', 'Blade', 'Shield', 'Shield', 'Crest', 'Blank'];

export function rollDice(r: Rng, count: number): [DieFace[], Rng] {
  const result: DieFace[] = [];
  const n = Math.max(0, count);
  for (let i = 0; i < n; i++) {
    const [idx, next] = nextInt(r, DIE_FACES.length);
    r = next;
    result.push(DIE_FACES[idx]!);
  }
  return [result, r];
}

export function rollD20(r: Rng): [number, Rng] {
  const [v, next] = nextInt(r, INITIATIVE_DIE_SIDES);
  return [v + 1, next];
}

export function blades(faces: readonly DieFace[]): number {
  return faces.filter((f) => f === 'Blade' || f === 'Crest').length;
}

export function shields(faces: readonly DieFace[]): number {
  return faces.filter((f) => f === 'Shield' || f === 'Crest').length;
}
