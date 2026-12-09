import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, isRoomCode, normalizeRoomCode } from '../src/index';

describe('roomCode', () => {
  it('room codes use the 31-letter alphabet and normalise case', () => {
    expect(ROOM_CODE_ALPHABET).toBe('ABCDEFGHJKMNPQRSTUVWXYZ23456789');
    expect(ROOM_CODE_ALPHABET.length).toBe(31);
    for (const bad of ['ßßß', 'ſXXXXX', 'ßßßßßß']) expect(isRoomCode(bad)).toBe(false);
    for (const ch of '0O1IL') expect(ROOM_CODE_ALPHABET).not.toContain(ch);
    expect(normalizeRoomCode(' k7qf2z ')).toBe('K7QF2Z');
    expect(isRoomCode('k7qf2z')).toBe(true);
    for (const bad of ['K7QF2', 'K7QF2O', '']) expect(isRoomCode(bad)).toBe(false);
  });
});
