// Dev page: /?dev=dice. The dice tray on its own: a combat roll you defend (the defense dice shake until you click the
// tray or Roll defense), one the computer defends, a fall with no defense roll, the omen die, and initiative for two or
// four players. &roll=combat|ai|omen|initiative|initiative4 starts one at load, &auto=1 never waits for a click, and
// &speed=2 plays faster. The faces are made up for the preview (fixed, so screenshots repeat); in a match they come
// from the rules' events. window.shackleDice is the tray, for inspection.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DieFace } from '@shackle/rules';
import { DiceTray, preferredTrayHeight, rulesCounts } from '../dice/diceTray';
import { playerColor } from '../table/visualCatalog';

type Sample = 'combat' | 'ai' | 'fall' | 'omen' | 'initiative' | 'initiative4';
const SAMPLES: readonly [Sample, string][] = [
  ['combat', 'Attack, you defend'], ['ai', 'Attack, computer defends'], ['fall', 'Fall (no defense)'], ['omen', 'Omen'],
  ['initiative', 'Initiative (2)'], ['initiative4', 'Initiative (4)'],
];
const ATTACK: DieFace[] = ['Blade', 'Crest', 'Shield', 'Blade', 'Blank'];
const DEFENSE: DieFace[] = ['Shield', 'Blank', 'Crest', 'Blade'];
const TRAY_WIDTH = 440;

function play(tray: DiceTray, sample: Sample): Promise<void> {
  switch (sample) {
    case 'combat': return tray.rollCombat(ATTACK, DEFENSE, rulesCounts, true, { title: 'Warden attacks Ruinmaw', wounds: 1 });
    case 'ai': return tray.rollCombat(ATTACK.slice(0, 3), DEFENSE.slice(0, 3), rulesCounts, false, { title: 'Ruinmaw attacks Warden', wounds: 0 });
    case 'fall': return tray.rollCombat(['Blade', 'Blank'], null, rulesCounts, false, { title: 'Warden falls 4 levels', wounds: 1 });
    case 'omen': return tray.rollOmen(17, 12, { title: 'Seer: Omen of Rust', success: true });
    case 'initiative': return tray.rollInitiative([
      { player: 0, value: 14, color: playerColor(0), name: 'You' },
      { player: 1, value: 6, color: playerColor(1), name: 'Computer' },
    ], { turnOrder: [0, 1] });
    case 'initiative4': return tray.rollInitiative([
      { player: 0, value: 8, color: playerColor(0), name: 'You' },
      { player: 1, value: 19, color: playerColor(1), name: 'Computer 1' },
      { player: 2, value: 3, color: playerColor(2), name: 'Computer 2' },
      { player: 3, value: 12, color: playerColor(3), name: 'Computer 3' },
    ], { turnOrder: [1, 3, 0, 2] });
  }
}

export function DicePreview() {
  const host = useRef<HTMLDivElement>(null);
  const [tray, setTray] = useState<DiceTray | null>(null);
  const [status, setStatus] = useState('');
  const [sounds, setSounds] = useState(0);

  useEffect(() => {
    const t = new DiceTray(host.current!);
    const query = new URLSearchParams(window.location.search);
    t.autoAdvance = query.get('auto') === '1';
    t.speed = Number(query.get('speed') ?? '1') || 1;
    t.onSound = () => setSounds((n) => n + 1);
    const place = (): void => {
      const h = preferredTrayHeight(TRAY_WIDTH) + 60;
      t.setRect({ left: (window.innerWidth - TRAY_WIDTH) / 2, top: Math.max(70, (window.innerHeight - h) / 2), width: TRAY_WIDTH, height: h });
    };
    place();
    window.addEventListener('resize', place);
    (window as unknown as { shackleDice: DiceTray }).shackleDice = t;
    setTray(t);
    const first = query.get('roll') as Sample | null;
    if (first && SAMPLES.some(([s]) => s === first)) start(t, first);
    return () => {
      window.removeEventListener('resize', place);
      t.dispose();
    };
  }, []);

  function start(t: DiceTray, sample: Sample): void {
    setStatus(`${sample}: playing`);
    void play(t, sample).then(() => setStatus(`${sample}: done (wrong faces: ${t.tally.combat.wrong + t.tally.d20.wrong})`));
  }

  return (
    <div ref={host} style={{ position: 'fixed', inset: 0, background: 'radial-gradient(circle at 50% 40%, #4a3020, #1d120b)', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 12, top: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', font: '14px serif', color: '#eadfc8' }}>
        {SAMPLES.map(([s, label]) => (
          <button key={s} type="button" disabled={!tray} onClick={() => tray && start(tray, s)}>{label}</button>
        ))}
        <button type="button" disabled={!tray} onClick={() => tray?.dismiss()}>Dismiss</button>
        <span>{status} · sounds {sounds}</span>
      </div>
    </div>
  );
}
