export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export const normalizeRoomCode = (s: string): string => s.trim().toUpperCase();

export function isRoomCode(s: string): boolean {
  const c = normalizeRoomCode(s);
  if (c.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of c) if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  return true;
}
