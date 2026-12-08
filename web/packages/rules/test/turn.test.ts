// Ported from tests/Tactics.Rules.Tests/TurnTests.cs
// Only Watchful_NeedsNoSettings is ported here. The other 11 TurnTests cases (Turn_*, Legal_ListsEachTurn_UntilTheFigureMoves,
// LargeTurn_*, Watchful_IsNeverAttackedFromBehind_AndStrikesAllRound, Watchful_AttacksBehindItself) need MoveFigure,
// TurnFigure, AttackFigure, Movement or Combat and are deferred to Task 8.
import { describe, it } from 'vitest';
import { checkAbility } from '../src/abilityRegistry';
import { ABILITY_IDS, settingsOf } from '../src/unitCard';

describe('TurnTests', () => {
  it('Watchful_NeedsNoSettings', () => {
    checkAbility('x', { id: ABILITY_IDS.Watchful, name: 'Eyes', text: '', settings: settingsOf() });
  });
});
