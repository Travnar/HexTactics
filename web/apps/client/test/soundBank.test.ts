import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RECORDED, type RecordedId, SOUND_DIR, SoundBank, pickTake } from '../src/audio/soundBank';

const here = dirname(fileURLToPath(import.meta.url));
const godotAudio = join(here, '..', '..', '..', '..', 'godot', 'assets', 'free', 'kenney', 'audio');

describe('soundBank', () => {
  it('every sound id maps to files that exist in godot/assets/free/kenney/audio', () => {
    const ids: RecordedId[] = ['place', 'dice', 'knock', 'click', 'hit', 'wood'];
    expect(SOUND_DIR).toBe('assets/free/kenney/audio/');
    for (const id of ids) {
      const takes = RECORDED[id].files;
      expect(takes.length, id).toBeGreaterThan(0);
      for (const f of takes) expect(existsSync(join(godotAudio, `${f}.ogg`)), `${id}: ${f}.ogg`).toBe(true);
    }
    // the takes SoundBank.cs uses
    expect(RECORDED.place.files).toEqual(['chip-lay-1', 'chip-lay-2', 'chip-lay-3']);
    expect(RECORDED.hit.files).toEqual(['impactWood_medium_000', 'impactWood_medium_001', 'impactWood_medium_002', 'impactWood_medium_003', 'impactWood_medium_004']);
  });

  it('never plays the same take twice running', () => {
    let last = -1;
    for (let i = 0; i < 200; i++) {
      const take = pickTake(5, last, Math.random);
      expect(take).not.toBe(last);
      expect(take).toBeGreaterThanOrEqual(0);
      expect(take).toBeLessThan(5);
      last = take;
    }
    expect(pickTake(1, 0, Math.random)).toBe(0);
  });

  it('is a silent no-op with no audio available', () => {
    const bank = new SoundBank();
    expect(() => { bank.play('hit'); bank.play('turn', 0.5); bank.unlock(); }).not.toThrow();
    bank.volume = 0.3;
    expect(bank.volume).toBe(0.3);
    bank.dispose();
  });
});
