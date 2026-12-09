// The attack preview (Godot AttackPanel.cs, filled as AttackPreviewController does): before anything is rolled, the
// attack and defense dice with each source listed, the expected wounds and the chance to destroy the target. Every
// number comes from the model's AttackPreview, which the rules' combat-dice queries and odds fill. Roll sends the attack
// (MatchModel.confirm); Cancel or Esc backs out (MatchModel.back) and keeps the attacker selected.
import { useEffect, useRef } from 'preact/hooks';
import { type AttackPreview as Preview, type OddsModifier } from '../match/turnIntent';
import { type Rect } from './layout';

export type AttackPreviewProps = {
  readonly preview: Preview;
  /** The attacker's and target's names, as the log writes them. */
  readonly attacker: string;
  readonly target: string;
  readonly onRoll: () => void;
  readonly onCancel: () => void;
  readonly rect?: Rect;
};

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));
const capitalize = (s: string): string => (s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1));

/** "Attack 3" for a side's own dice, "Higher ground +1" for the rest (AttackPanel.Describe). */
function describe(m: OddsModifier, first: boolean): string {
  const base = first && (m.name === 'Attack' || m.name === 'Defense');
  return base ? `${m.name} ${m.dice}` : `${m.name} ${signed(m.dice)}`;
}

/** A chance as a whole percent that never claims a sure thing (100) or no chance (0) unless it is one. */
export function percent(chance: number): number {
  const n = Math.round(chance * 100);
  if (n >= 100 && chance < 1) return 99;
  if (n <= 0 && chance > 0) return 1;
  return n;
}

/** The preview's lines, as AttackPanel.Open words them. */
export function previewLines(p: Preview, attacker: string, target: string): {
  title: string; attack: string[]; defense: string[]; odds: string;
} {
  const side = (s: 'attack' | 'defense'): string[] =>
    p.modifiers.filter((m) => m.side === s).map((m, i) => describe(m, i === 0));
  return {
    title: `${capitalize(attacker)} attacks ${target}`,
    attack: [`Attack dice: ${p.attackDice}`, ...side('attack')],
    defense: [`Defense dice: ${Math.max(0, p.defenseDice)}`, ...side('defense')],
    odds: `Expected wounds ${p.expectedWounds.toFixed(1)} · ${percent(p.killChance)}% to destroy`,
  };
}

export function AttackPreview(props: AttackPreviewProps) {
  const lines = previewLines(props.preview, props.attacker, props.target);
  const roll = useRef<HTMLButtonElement>(null);
  useEffect(() => roll.current?.focus({ preventScroll: true }), [props.preview.attackerId, props.preview.targetId]);
  const r = props.rect;
  return (
    <div class="panel modal attack-preview" role="dialog" aria-label={lines.title}
      style={r && { position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, maxHeight: `${r.height}px` }}>
      <div class="heading center">{lines.title}</div>
      <div class="dice-lines">
        {lines.attack.map((l, i) => <div class={i === 0 ? 'total' : 'source'}>{l}</div>)}
      </div>
      <div class="dice-lines">
        {lines.defense.map((l, i) => <div class={i === 0 ? 'total' : 'source'}>{l}</div>)}
      </div>
      <div class="odds">{lines.odds}</div>
      <div class="buttons">
        <button ref={roll} type="button" class="button" onClick={() => props.onRoll()}>Roll</button>
        <button type="button" class="button" onClick={() => props.onCancel()}>Cancel</button>
      </div>
    </div>
  );
}
