// The @shackle/ai barrel: a port of src/Tactics.Ai (see PORT-NOTES.md for the file map).
export { type Agent, InvalidOperationException } from './agent';
export { expectedWounds, moreBlocksThanHits, oddsAgainst, woundDistribution } from './odds';
export { KILL_BONUS } from './evaluation';
export { bestFacing, facingFor, plannedTarget } from './facingPlanner';
export { EXPOSURE_WEIGHT, JITTER, REPEAT_RATIO, offense, planOrders } from './orderPlanner';
export {
  APPROACH_WEIGHT,
  BELL_WEIGHT,
  COFFER_WEIGHT,
  DISENGAGE_COST,
  HEIGHT_WEIGHT,
  MEND_WEIGHT,
  MIN_IMPROVEMENT,
  RAISE_WEIGHT,
  SHRINE_WEIGHT,
  THREAT_WEIGHT,
  nextActivationCommand,
  turnFor,
} from './activationPlanner';
export { GreedyAgent } from './greedyAgent';
export { runMatch } from './matchRunner';
export { SPEND_PERCENT, TRIES, chooseArmy } from './armyDrafter';
export { chooseDraftPick } from './turnDraftPicker';
