// Every room, by code: fresh codes, lookups (case-insensitive) and the idle sweep.
import * as lobby from '@shackle/lobby';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, isRoomCode, normalizeRoomCode } from '@shackle/protocol';
import { findMap } from './data';
import { DEFAULT_MATCH_ENV, type MatchEnv } from './matchHost';
import { type Member, Room } from './room';

/** A room with nobody connected for this long is deleted. */
export const ROOM_IDLE_MS = 30 * 60_000;

/** A uniform random in [0, 1) from `crypto.getRandomValues`. */
export function cryptoRandom(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] as number) / 2 ** 32;
}

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  private readonly owners = new Map<Room, string>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly random: () => number = cryptoRandom,
    private readonly env: MatchEnv = DEFAULT_MATCH_ENV,
  ) {}

  /** A new room on `mapId` with `host` in seat 0, under a code no other room has. Throws for an unknown map. */
  create(host: Member, mapId: string, owner = ''): Room {
    const map = findMap(mapId);
    if (map === undefined) throw new Error(`No map has the id ${mapId}.`);
    const code = this.freshCode();
    const room = new Room(code, lobby.create(host.name, map.id, map.name, map.json), this.now, (r) => this.renew(r), this.env);
    this.rooms.set(code, room);
    this.owners.set(room, owner);
    room.seatHost(host);
    return room;
  }

  /** Gives the room a code no other room has; the old code stops resolving. Returns the new code. */
  renew(room: Room): string {
    if (this.rooms.get(room.code) !== room) return room.code;
    const code = this.freshCode();
    this.rooms.delete(room.code);
    this.rooms.set(code, room);
    room.setCode(code);
    return code;
  }

  /** The room with this code, in any case and with spaces around it; undefined if none. */
  find(code: string): Room | undefined {
    return isRoomCode(code) ? this.rooms.get(normalizeRoomCode(code)) : undefined;
  }

  /** Deletes the room (when its last human left), stopping its match. */
  delete(room: Room): void {
    if (this.rooms.get(room.code) !== room) return;
    this.rooms.delete(room.code);
    this.owners.delete(room);
    room.close();
  }

  /** The codes of the rooms with a match running, in the order the rooms were made. */
  matchCodes(): string[] {
    return [...this.rooms.values()].filter((room) => room.match !== null).map((room) => room.code);
  }

  /** Stops every room's match (the server is closing). */
  closeAll(): void {
    for (const room of this.rooms.values()) room.close();
    this.owners.clear();
  }

  /** Deletes every room with nobody connected for `ROOM_IDLE_MS`. */
  sweep(): void {
    for (const room of [...this.rooms.values()]) if (room.idleFor(ROOM_IDLE_MS)) this.delete(room);
  }

  /** How many live rooms `owner` opened. */
  ownedBy(owner: string): number {
    let n = 0;
    for (const o of this.owners.values()) if (o === owner) n++;
    return n;
  }

  get size(): number {
    return this.rooms.size;
  }

  private freshCode(): string {
    let code: string;
    do code = this.newCode();
    while (this.rooms.has(code));
    return code;
  }

  private newCode(): string {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      const k = Math.min(Math.floor(this.random() * ROOM_CODE_ALPHABET.length), ROOM_CODE_ALPHABET.length - 1);
      code += ROOM_CODE_ALPHABET[k];
    }
    return code;
  }
}
