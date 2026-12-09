import {
  type Command, assignOrders, attackFigure, endActivation, hex, moveFigure, turnFigure, useSpecialAttack,
} from '@shackle/rules';
import { describe, expect, it } from 'vitest';
import { decode, encode, parseCommand } from '../src/index';

const GOOD: readonly Command[] = [
  assignOrders(0, ['0:a', '0:b', '0:c']),
  assignOrders(1, ['1:a', '1:a', '1:b'], '1:b'),
  moveFigure(0, 3, hex(1, -2)),
  moveFigure(2, 3, hex(1, -2), true, [{ figureId: 4, setDown: hex(0, -2) }], 5),
  attackFigure(1, 3, 7),
  useSpecialAttack(0, 3, 'area_attack', hex(-1, 0)),
  turnFigure(0, 3, 2),
  endActivation(4),
];

const move = moveFigure(0, 3, hex(1, -2)) as unknown as Record<string, unknown>;

/** Each of these is refused. */
const BAD: readonly [string, unknown][] = [
  ['not an object', 'EndActivation'],
  ['null', null],
  ['an array', [{ type: 'EndActivation', player: 0 }]],
  ['a Map', new Map<string, unknown>([['type', 'EndActivation'], ['player', 0]])],
  ['an unknown type', { type: 'Teleport', player: 0 }],
  ['no type', { player: 0 }],
  ['a fractional player', { type: 'EndActivation', player: 0.5 }],
  ['a string player', { type: 'EndActivation', player: '0' }],
  ['a bigint player', { type: 'EndActivation', player: 0n }],
  ['an extra key', { type: 'EndActivation', player: 0, extra: 1 }],
  ['unitIds as a string', { type: 'AssignOrders', player: 0, unitIds: '0:a', feint: null }],
  ['unitIds with a number', { type: 'AssignOrders', player: 0, unitIds: ['0:a', 1, '0:b'], feint: null }],
  ['a numeric feint', { type: 'AssignOrders', player: 0, unitIds: ['0:a'], feint: 3 }],
  ['a missing feint', { type: 'AssignOrders', player: 0, unitIds: ['0:a'] }],
  ['a non-hex destination', { ...move, destination: 'q1r-2' }],
  ['a hex with an extra key', { ...move, destination: { q: 1, r: -2, s: 1 } }],
  ['a fractional hex', { ...move, destination: { q: 1.5, r: -2 } }],
  ['a hex missing r', { ...move, destination: { q: 1 } }],
  ['useLeap as a string', { ...move, useLeap: 'yes' }],
  ['carried as an object', { ...move, carried: { figureId: 4, setDown: { q: 0, r: 0 } } }],
  ['a carried figure without setDown', { ...move, carried: [{ figureId: 4 }] }],
  ['a carried figure with a bad setDown', { ...move, carried: [{ figureId: 4, setDown: [0, 0] }] }],
  ['a fractional facing', { ...move, facing: 1.5 }],
  ['a fractional figureId', { ...move, figureId: 3.5 }],
  ['an attack without a target', { type: 'AttackFigure', player: 0, attackerId: 3 }],
  ['an ability id that is a number', { type: 'UseSpecialAttack', player: 0, figureId: 3, abilityId: 7, target: { q: 0, r: 0 } }],
  ['a turn with a null facing', { type: 'TurnFigure', player: 0, figureId: 3, facing: null }],
  ['an inherited key', Object.assign(Object.create({ type: 'EndActivation' }) as object, { player: 0 })],
];

describe('parseCommand', () => {
  it('accepts every command the rules build, also after the wire codec', () => {
    for (const c of GOOD) {
      expect(parseCommand(c)).toEqual(c);
      expect(parseCommand(decode(encode(c)))).toEqual(c);
    }
  });

  it.each(BAD)('refuses %s', (_why, v) => {
    expect(parseCommand(v)).toBeNull();
  });
});
