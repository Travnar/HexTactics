// Checks the shape of a lobby action that came off the wire. Only the shape: what an action may do is the lobby's call.
import type { LobbyAction } from '@shackle/protocol';
import { DRAFT_STYLES, type DraftStyle } from '@shackle/rules';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isSeat = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1000;
/** A whole number (teams, rounds and army points are never fractional). */
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const MAX_ARMY_IDS = 200;
const MAX_ID_LENGTH = 100;

/** The action if it has the shape of one the room handles, else null. */
export function parseAction(v: unknown): LobbyAction | null {
  if (!isObject(v) || typeof v.kind !== 'string') return null;
  switch (v.kind) {
    case 'takeSeat':
      return isSeat(v.seat) ? { kind: 'takeSeat', seat: v.seat } : null;
    case 'setKind':
      return isSeat(v.seat) && (v.seatKind === 'Open' || v.seatKind === 'Computer' || v.seatKind === 'Closed')
        ? { kind: 'setKind', seat: v.seat, seatKind: v.seatKind }
        : null;
    case 'setTeam':
      return isSeat(v.seat) && isInt(v.team) ? { kind: 'setTeam', seat: v.seat, team: v.team } : null;
    case 'setMap':
      return typeof v.mapId === 'string' ? { kind: 'setMap', mapId: v.mapId } : null;
    case 'setRules': {
      const r = v.rules;
      if (!isObject(r) || !isInt(r.rounds) || !isInt(r.armyPoints) || typeof r.draftStyle !== 'string') return null;
      if (!(DRAFT_STYLES as readonly string[]).includes(r.draftStyle)) return null;
      return { kind: 'setRules', rules: { rounds: r.rounds, armyPoints: r.armyPoints, draftStyle: r.draftStyle as DraftStyle } };
    }
    case 'setArmiesShown':
      return typeof v.shown === 'boolean' ? { kind: 'setArmiesShown', shown: v.shown } : null;
    case 'setArmy': {
      const ids = v.cardIds;
      if (!Array.isArray(ids) || ids.length > MAX_ARMY_IDS) return null;
      if (!ids.every((x) => typeof x === 'string' && x.length <= MAX_ID_LENGTH)) return null;
      return { kind: 'setArmy', cardIds: ids as string[] };
    }
    case 'setReady':
      return typeof v.ready === 'boolean' ? { kind: 'setReady', ready: v.ready } : null;
    case 'startTurnDraft':
    case 'newLink':
    case 'startMatch':
      return { kind: v.kind };
    case 'kick':
      return isSeat(v.seat) ? { kind: 'kick', seat: v.seat } : null;
    case 'answerRequest':
      return isInt(v.requestId) && typeof v.approve === 'boolean'
        ? { kind: 'answerRequest', requestId: v.requestId, approve: v.approve }
        : null;
    default:
      return null;
  }
}
