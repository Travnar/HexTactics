// Ported from src/Tactics.Rules/LegalCommands.cs.
import { hasLeap, mayAttack } from './abilities';
import { canAttack } from './combat';
import { type Command, attackFigure, endActivation, moveFigure, turnFigure, useSpecialAttack } from './commands';
import { activePlayer, cardOf, livingFiguresOfUnit, type GameState } from './gameState';
import { type Hex, hexFromKey } from './hex';
import { landingFacings, reachable } from './movement';
import { mayUseSpecial, specialAttacksOf, specialTargets } from './specialAttacks';
import { sortedById } from './util';

const byQThenR = (a: Hex, b: Hex): number => a.q - b.q || a.r - b.r;

/**
 * Every legal command for the active player during a turn: each move for each unmoved figure (a Leap variant only
 * where the destination needs it) and each way it could turn in place instead, each attack, each special attack at each
 * of its targets, and EndActivation. Empty outside the Turns phase.
 */
export function legalCommandsForTurn(s: GameState): Command[] {
  const result: Command[] = [];
  const act = s.current;
  if (s.phase !== 'Turns' || act === null) return result;
  const p = activePlayer(s);
  const figures = [...livingFiguresOfUnit(s, s.units.get(act.unitId)!)].sort((a, b) => a.id - b.id);
  if (act.attacked.size === 0) {
    for (const f of figures.filter((f) => !act.moved.has(f.id))) {
      const plain = reachable(s, f.id, false);
      const plainDests = [...plain.keys()].map(hexFromKey).sort(byQThenR);
      for (const dest of plainDests) result.push(moveFigure(p, f.id, dest));
      if (hasLeap(cardOf(s, f))) {
        const leapDests = [...reachable(s, f.id, true).keys()].filter((k) => !plain.has(k)).map(hexFromKey).sort(byQThenR);
        for (const dest of leapDests) result.push(moveFigure(p, f.id, dest, true));
      }
      for (const facing of landingFacings(s, f, f.hex).filter((fc) => fc !== f.facing)) result.push(turnFigure(p, f.id, facing));
    }
  }
  for (const f of figures)
    for (const t of sortedById(s.figures))
      if (mayAttack(s, f, t) && canAttack(s, f, t)) result.push(attackFigure(p, f.id, t.id));
  for (const f of figures.filter((f) => mayUseSpecial(s, f)))
    for (const a of specialAttacksOf(cardOf(s, f)))
      for (const target of specialTargets(s, f, a)) result.push(useSpecialAttack(p, f.id, a.id, target));
  result.push(endActivation(p));
  return result;
}
