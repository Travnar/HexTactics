// Dev page: /?dev=cards. The card table, order tray, HUD, log, attack preview and initiative panel over a real game: a
// LocalRoom with an InlineAiRunner, played through a MatchModel exactly as the match screen will (Task 8), but with no 3D
// board and instant playback. You are seat 0 with the Ironbound army.
//   &seats=2..4   players (default 2)        &seed=N       the room's seed (default 7)
//   &auto=1       place and confirm your orders at once (then the round plays to your turn)
//   &pin=1        pin your first unit's card  &attack=1     open the attack preview
//   &banner=1     keep a turn banner up       &initiative=1 open the initiative panel (needs WebGL for the dice)
// window.shackleCards is the model and window.shackleTray the dice tray, for inspection. The log lines here are plain stand-ins; Task 7 writes the real ones.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  type GameEvent, type GameState, type InitiativeRolled, DEFAULT_MATCH_RULES, activePlayer, livingFigures,
} from '@shackle/rules';
import { loadGameData, mapById } from '../data';
import { DiceTray, type TrayState, rulesCounts } from '../dice/diceTray';
import { MatchModel } from '../match/matchModel';
import { type OrderDraft } from '../match/orders';
import { attackPreview } from '../match/turnIntent';
import { InlineAiRunner } from '../room/aiRunner';
import { LocalRoom } from '../room/localRoom';
import { playerColor } from '../table/visualCatalog';
import { AttackPreview } from '../ui/AttackPreview';
import { CardTable } from '../ui/CardTable';
import { Hud, useBanner } from '../ui/Hud';
import { InitiativePanel, initiativeStageRect } from '../ui/InitiativePanel';
import { tableLayout } from '../ui/layout';
import { Log, type LogLine } from '../ui/Log';
import { numeral, playerName, seatCss, unitName, whoseTurn } from '../ui/names';
import { OrderTray, placeOnCard } from '../ui/OrderTray';
import '../ui/theme.css';

const query = new URLSearchParams(window.location.search);
const flag = (name: string): boolean => query.get(name) === '1';

/** A stand-in log line per event, so the log has something real in it. */
function describe(view: GameState, me: number, e: GameEvent): LogLine | null {
  const who = (p: number): string => playerName(view, me, p);
  const figure = (id: number): string => {
    const f = view.figures.get(id);
    return f === undefined ? `figure ${id}` : unitName(view, f.unitId);
  };
  switch (e.type) {
    case 'InitiativeRolled': return { text: `Initiative: ${e.turnOrder.map(who).join(', ')}`, strong: true };
    case 'TurnStarted': return { text: `${who(e.player)}: order ${numeral(e.orderIndex)}, ${unitName(view, e.unitId)}`, color: seatCss(e.player) };
    case 'TurnSkipped': return { text: `${who(e.player)}: order ${numeral(e.orderIndex)} skipped`, color: seatCss(e.player) };
    case 'FigureMoved': return { text: `${figure(e.figureId)} moves ${e.path.length - 1} hexes` };
    case 'AttackResolved': return { text: `${figure(e.attackerId)} attacks ${figure(e.targetId)}: ${e.wounds} wound${e.wounds === 1 ? '' : 's'}` };
    case 'FigureDestroyed': return { text: `${figure(e.figureId)} is destroyed`, color: '#e0705a' };
    case 'RoundEnded': return { text: 'The round ends', strong: true };
    case 'GameEnded': return { text: 'Game over', strong: true };
    default: return null;
  }
}

export function CardsPreview() {
  const seats = Math.min(4, Math.max(2, Number(query.get('seats') ?? '2') || 2));
  const data = loadGameData();
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [, setTick] = useState(0);
  const [log, setLog] = useState<LogLine[]>([]);
  const [pinned, setPinned] = useState<string | null>(null);
  const [attack, setAttack] = useState(flag('attack'));
  const [tray, setTray] = useState<DiceTray | null>(null);
  const [trayState, setTrayState] = useState<TrayState | null>(null);
  const lastInitiative = useRef<InitiativeRolled | null>(null);
  const { banner, show: showBanner } = useBanner();
  const [bannerColor, setBannerColor] = useState<string | undefined>(undefined);

  const model = useMemo(() => {
    const room = new LocalRoom({
      board: mapById('ridge').board, cards: data.cards, humanArmy: data.armies.get('ironbound')!.cardIds,
      opponents: seats - 1, rules: DEFAULT_MATCH_RULES, seed: BigInt(query.get('seed') ?? '7'), mapId: 'ridge',
    }, new InlineAiRunner(), { minThinkMs: 400 });
    const m = new MatchModel(room);
    (window as unknown as { shackleCards: MatchModel }).shackleCards = m;
    return m;
  }, []);
  const layout = useMemo(() => tableLayout(size.w, size.h, seats), [size.w, size.h, seats]);

  // Instant playback: each batch's events go to the log (and the banner), then the model shows its view at once.
  useEffect(() => {
    const off = model.subscribe(() => {
      setTick((n) => n + 1);
      const head = model.queue[0];
      if (head === undefined) return;
      const view = head.viewAfter;
      const lines = head.events.map((e) => describe(view, model.seat ?? 0, e)).filter((l): l is LogLine => l !== null);
      for (const e of head.events) {
        if (e.type === 'InitiativeRolled') lastInitiative.current = e;
        if (e.type === 'TurnStarted') {
          setBannerColor(seatCss(e.player));
          void showBanner(whoseTurn(view, model.seat, e.player));
        }
      }
      if (lines.length > 0) setLog((l) => [...l, ...lines].slice(-200));
      queueMicrotask(() => model.playbackFinished());
    });
    setTick((n) => n + 1);
    return () => off();
  }, [model]);

  useEffect(() => {
    const resize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  // The dice tray: its own panel on the open table, or bare inside the initiative panel (which makes it bare).
  useEffect(() => {
    const t = new DiceTray(host.current!);
    if (t.element) t.element.style.zIndex = '20';
    (window as unknown as { shackleTray: DiceTray }).shackleTray = t;
    const off = t.onChange((s) => setTrayState(s));
    setTray(t);
    return () => { off(); t.dispose(); };
  }, []);
  useEffect(() => {
    if (tray === null) return;
    const initiative = trayState?.mode === 'initiative' && trayState.visible;
    tray.setRect(initiative ? initiativeStageRect(layout.initiative) : layout.dice);
  }, [tray, trayState?.mode, trayState?.visible, layout]);

  const view = model.view;
  const me = model.seat;

  // The flags that set the page up for a screenshot.
  const setUp = useRef(false);
  useEffect(() => {
    if (setUp.current || view === null || me === null) return;
    setUp.current = true;
    const mine = [...view.units.values()].filter((u) => u.owner === me);
    if (flag('pin') && mine[0]) setPinned(mine[0].id);
    if (flag('auto') && model.orders !== null) {
      let d = model.orders;
      [0, 1, 2, 0].forEach((i, slot) => { d = d.placeOnUnit(view, slot, mine[i % mine.length]!.id); });
      model.assignOrders(d);
    } else if (model.orders !== null && mine.length > 1) {
      // Two coins on the table already, so the tray shows placed and unplaced coins.
      model.setOrders(model.orders.placeOnUnit(view, 0, mine[0]!.id).placeOnUnit(view, 2, mine[1]!.id));
    }
  }, [view, me]);

  function runInitiative(): void {
    const v = model.view;
    const t = tray;
    if (v === null || t === null) return;
    const e = lastInitiative.current;
    const rolls = e !== null ? [...e.rolls].sort(([a], [b]) => a - b) : v.players.map((p, i): [number, number] => [p.id, [14, 6, 19, 3][i] ?? 10]);
    const order = e?.turnOrder ?? [...rolls].sort(([, a], [, b]) => b - a).map(([p]) => p);
    void t.rollInitiative(rolls.map(([player, value]) => ({ player, value, color: playerColor(player), name: playerName(v, me, player) })),
      { turnOrder: order });
  }
  const initiativeShown = useRef(false);
  useEffect(() => {
    if (!flag('initiative') || tray === null || view === null || initiativeShown.current) return;
    if (flag('auto') && lastInitiative.current === null) return; // wait for this round's real roll
    initiativeShown.current = true;
    runInitiative();
  }, [tray, view]);

  if (view === null) return <div ref={host} class="dev-cards" style={{ position: 'fixed', inset: 0, background: '#1d120b' }} />;

  const ordersOpen = model.canAct() && view.phase === 'AssignOrders';
  const draft: OrderDraft | null = model.orders;
  const setDraft = (d: OrderDraft): void => model.setOrders(d);
  const myFigure = me === null ? undefined : livingFigures(view, me)[0];
  const enemyFigure = me === null ? undefined : view.players.filter((p) => p.id !== me).flatMap((p) => livingFigures(view, p.id))[0];
  const preview = attack && myFigure && enemyFigure ? attackPreview(view, myFigure.id, enemyFigure.id) : null;
  const figureName = (id: number): string => unitName(view, view.figures.get(id)!.unitId);
  const intent = model.intent();

  return (
    <div ref={host} class="dev-cards" style={{
      position: 'fixed', inset: 0, overflow: 'hidden',
      background: 'radial-gradient(ellipse at 45% 40%, #5a3b25, #2a1a10 60%, #140c07)',
    }}>
      <div class="table-ui">
        <CardTable
          view={view} me={me} layout={layout} orders={draft} ordersOpen={ordersOpen}
          playerName={(p) => playerName(view, me, p)}
          pinned={pinned} onPin={setPinned}
          onUnitClick={(unitId) => { if (ordersOpen && draft) setDraft(placeOnCard(draft, view, unitId)); }}
          onDropOrder={(slot, unitId) => draft && setDraft(draft.placeOnUnit(view, slot, unitId))}
          onPickMarker={(slot) => draft && setDraft(draft.pick(slot))}
          onMarkerOff={(slot) => draft && setDraft(draft.remove(slot))}
          specials={intent.specials} onSpecial={(id) => model.aim(id)}
        />
        {ordersOpen && draft && (
          <OrderTray draft={draft} round={view.round} enabled={ordersOpen} rect={layout.orderTray}
            unitName={(id) => unitName(view, id)} onChange={setDraft} onConfirm={(d) => model.assignOrders(d)} />
        )}
        <Hud
          view={view} me={me} layout={layout} playerName={(p) => playerName(view, me, p)}
          banner={banner?.text ?? (flag('banner') ? 'Your turn' : null)} bannerColor={banner?.color ?? bannerColor ?? (flag('banner') ? seatCss(me ?? 0) : undefined)}
          thinking={model.thinking} refusal={model.refusal} error={model.error}
          message={ordersOpen ? 'Drag an order onto one of your cards, or pick one and click a card or figure.'
            : view.phase === 'Turns' && me !== null && view.current !== null && activePlayer(view) === me ? 'Your activation: end it when you are done.' : null}
          canEnd={model.canEndActivation()} onEnd={() => model.endActivation()}
          canUndo={model.selection.kind !== 'none' || attack || pinned !== null}
          onUndo={() => { if (attack) setAttack(false); else if (!model.back()) { if (pinned !== null) setPinned(null); else model.select(null); } }}
        />
        <Log lines={log} rect={layout.log} />
        {preview && (
          <AttackPreview preview={preview} attacker={figureName(preview.attackerId)} target={figureName(preview.targetId)}
            rect={layout.attack} onRoll={() => {
              setAttack(false);
              void tray?.rollCombat(['Blade', 'Blade', 'Shield'], ['Shield', 'Blank'], rulesCounts, false,
                { title: `${figureName(preview.attackerId)} attacks ${figureName(preview.targetId)}`, wounds: 1 })
                .then(() => tray?.dismiss());
            }} onCancel={() => setAttack(false)} />
        )}
        {trayState && tray && (
          <InitiativePanel state={trayState} rect={layout.initiative} tray={tray} onRoll={() => tray.pressRoll()} onBegin={() => tray.pressBegin()} />
        )}
        <div class="dev-tools" style={{
          position: 'absolute', left: `${layout.board.left + 8}px`, top: `${layout.banner.top + layout.banner.height + 8}px`,
          display: 'flex', gap: '6px', flexWrap: 'wrap', pointerEvents: 'auto', maxWidth: `${layout.board.width / 3}px`,
        }}>
          <button type="button" class="button" onClick={() => setAttack((a) => !a)}>Attack preview</button>
          <button type="button" class="button" onClick={() => { setBannerColor(seatCss(me ?? 0)); void showBanner('Your turn'); }}>Banner</button>
          <button type="button" class="button" onClick={() => runInitiative()}>Initiative</button>
        </div>
      </div>
    </div>
  );
}
