// The exact shape of a rules `Command` arriving from a browser. `apply` trusts its input's types, so a command whose
// fields have the wrong types could corrupt a held game. This checks the shape only (types, whole numbers, arrays of
// the right elements, and no keys beyond the command's own); whether the command is legal is the rules' call. Pure.
import type { CarriedFigure, Command, Hex } from '@shackle/rules';

type Obj = Record<string, unknown>;

/** A plain object (not an array, Map, Set or class instance) with exactly these own keys. */
function exact(v: unknown, keys: readonly string[]): v is Obj {
  if (typeof v !== 'object' || v === null) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  if (proto !== Object.prototype && proto !== null) return false;
  const own = Object.keys(v);
  return own.length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(v, k));
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isHex = (v: unknown): v is Hex => exact(v, ['q', 'r']) && isInt(v.q) && isInt(v.r);
const isCarried = (v: unknown): v is CarriedFigure => exact(v, ['figureId', 'setDown']) && isInt(v.figureId) && isHex(v.setDown);
const isArrayOf = <T>(v: unknown, f: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.every(f);
const isString = (v: unknown): v is string => typeof v === 'string';

/** Each command type's keys, and the check of its fields (`type` and `player` are checked for all). */
const SHAPES: Record<Command['type'], { readonly keys: readonly string[]; readonly ok: (c: Obj) => boolean }> = {
  AssignOrders: {
    keys: ['unitIds', 'feint'],
    ok: (c) => isArrayOf(c.unitIds, isString) && (c.feint === null || isString(c.feint)),
  },
  MoveFigure: {
    keys: ['figureId', 'destination', 'useLeap', 'carried', 'facing'],
    ok: (c) => isInt(c.figureId) && isHex(c.destination) && typeof c.useLeap === 'boolean'
      && (c.carried === null || isArrayOf(c.carried, isCarried)) && (c.facing === null || isInt(c.facing)),
  },
  AttackFigure: { keys: ['attackerId', 'targetId'], ok: (c) => isInt(c.attackerId) && isInt(c.targetId) },
  UseSpecialAttack: {
    keys: ['figureId', 'abilityId', 'target'],
    ok: (c) => isInt(c.figureId) && isString(c.abilityId) && isHex(c.target),
  },
  TurnFigure: { keys: ['figureId', 'facing'], ok: (c) => isInt(c.figureId) && isInt(c.facing) },
  EndActivation: { keys: [], ok: () => true },
};

/** The value as a `Command` if it has exactly a command's shape, else null. Never throws. */
export function parseCommand(v: unknown): Command | null {
  if (typeof v !== 'object' || v === null) return null;
  const type = (v as Obj).type;
  if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(SHAPES, type)) return null;
  const shape = SHAPES[type as Command['type']];
  if (!exact(v, ['type', 'player', ...shape.keys]) || !isInt(v.player)) return null;
  return shape.ok(v) ? (v as unknown as Command) : null;
}
