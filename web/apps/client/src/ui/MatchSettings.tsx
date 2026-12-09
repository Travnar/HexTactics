// The Match settings screen before the draft against the computer (Godot MatchSettingsPanel.cs and MatchRulesEditor):
// rounds and army points as steppers clamped to MatchRules' ranges, the three draft styles each with the line saying
// what it means, and how many computer opponents (1 to 3, each in its own start zone, free-for-all). Continue goes to
// the draft; Back (or Esc) to the title.
import {
  type DraftStyle, type MatchRules, DRAFT_STYLES, MAX_MATCH_ROUNDS, MAX_POINTS, MIN_POINTS, MIN_ROUNDS, POINT_STEP,
} from '@shackle/rules';

/** At most three computer opponents offline (and never more than the map's start zones allow). */
export const MAX_OPPONENTS = 3;

export function styleName(s: DraftStyle): string {
  return s === 'Copies' ? 'Copies allowed' : s === 'OnePerArmy' ? 'One per army' : 'One per match';
}

export function styleText(s: DraftStyle): string {
  return s === 'Copies' ? 'A hero once per army; a squad as often as your points allow.'
    : s === 'OnePerArmy' ? 'Nothing repeats within an army, squads included.'
    : 'Each card goes to one army only: players take turns picking.';
}

export type MatchSettingsProps = {
  readonly rules: MatchRules;
  readonly opponents: number;
  /** The most opponents the chosen map has start zones for (capped at MAX_OPPONENTS). */
  readonly maxOpponents: number;
  readonly onChange: (rules: MatchRules, opponents: number) => void;
  readonly onContinue: () => void;
  readonly onBack: () => void;
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function Stepper(props: {
  readonly name: string; readonly value: number; readonly less: string; readonly more: string;
  readonly canLess: boolean; readonly canMore: boolean; readonly onStep: (d: number) => void;
}) {
  return (
    <div class="setting-row">
      <span class="setting-caption">{props.name}</span>
      <button type="button" class="button stepper" aria-label={props.less} disabled={!props.canLess} onClick={() => props.onStep(-1)}>−</button>
      <span class="setting-value" aria-label={props.name}>{props.value}</span>
      <button type="button" class="button stepper" aria-label={props.more} disabled={!props.canMore} onClick={() => props.onStep(1)}>+</button>
    </div>
  );
}

/**
 * The rules' own controls: rounds, army points and the draft style with its line. The match settings screen uses them,
 * and so does the online lobby (where only the host may change them: `disabled` for everyone else).
 */
export function RulesControls(props: { readonly rules: MatchRules; readonly onChange: (rules: MatchRules) => void; readonly disabled?: boolean }) {
  const { rules } = props;
  const off = props.disabled ?? false;
  const set = props.onChange;
  return (
    <>
      <Stepper name="Rounds" value={rules.rounds} less="Fewer rounds" more="More rounds"
        canLess={!off && rules.rounds > MIN_ROUNDS} canMore={!off && rules.rounds < MAX_MATCH_ROUNDS}
        onStep={(d) => set({ ...rules, rounds: clamp(rules.rounds + d, MIN_ROUNDS, MAX_MATCH_ROUNDS) })} />
      <Stepper name="Army points" value={rules.armyPoints} less="Fewer points" more="More points"
        canLess={!off && rules.armyPoints > MIN_POINTS} canMore={!off && rules.armyPoints < MAX_POINTS}
        onStep={(d) => set({ ...rules, armyPoints: clamp(rules.armyPoints + d * POINT_STEP, MIN_POINTS, MAX_POINTS) })} />
      <div class="setting-row">
        <span class="setting-caption">Draft</span>
        <div class="choice-row" role="radiogroup" aria-label="Draft">
          {DRAFT_STYLES.map((s) => (
            <button type="button" class={`button choice${rules.draftStyle === s ? ' chosen' : ''}`} role="radio"
              aria-checked={rules.draftStyle === s} title={styleText(s)} disabled={off}
              onClick={() => { if (rules.draftStyle !== s) set({ ...rules, draftStyle: s }); }}>
              {styleName(s)}
            </button>
          ))}
        </div>
      </div>
      <p class="setting-note">{styleText(rules.draftStyle)}</p>
    </>
  );
}

export function MatchSettings(props: MatchSettingsProps) {
  const { rules, opponents } = props;
  const set = (r: MatchRules, o = opponents): void => props.onChange(r, o);
  return (
    <div class="screen-dim">
      <div class="panel modal match-settings">
        <h2 class="heading">Match settings</h2>
        <p class="modal-text">Choose how this match is played. The defaults play the standard game.</p>
        <RulesControls rules={rules} onChange={(r) => set(r)} />
        <Stepper name="Computer opponents" value={opponents} less="Fewer opponents" more="More opponents"
          canLess={opponents > 1} canMore={opponents < props.maxOpponents}
          onStep={(d) => set(rules, clamp(opponents + d, 1, props.maxOpponents))} />
        <p class="setting-note">Free-for-all: each computer plays on its own, from its own start zone.</p>
        <div class="modal-buttons">
          <button type="button" class="button" onClick={props.onBack}>Back</button>
          <button type="button" class="button" onClick={props.onContinue} autoFocus>Continue</button>
        </div>
      </div>
    </div>
  );
}
