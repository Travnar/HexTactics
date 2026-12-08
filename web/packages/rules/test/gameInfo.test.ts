import { describe, expect, it } from 'vitest';
import { GAME_TITLE } from '../src/gameInfo';

describe('gameInfo', () => {
  it('has the game title', () => {
    expect(GAME_TITLE).toBe('Champions of Shackle');
  });
});
