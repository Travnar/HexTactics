// Dev page: /?dev=board&map=ridge (or emberfrost). Draws a map on the table with its start zones tinted in seat colors,
// outlines the hex under the pointer, and lets the camera be tried: right-drag orbits, middle-drag pans, the wheel
// zooms, WASD pans, and holding E looks from the eyes of a pretend figure on the first hex of zone 1 toward the center.
// With &figures=1 every card's figures stand on the board (Ironbound for seat 0, Unfettered for seat 1), with a sample
// of highlights round the first one; keys 1-4 play idle, walk, hit and death, F flashes a wound and H toggles the
// highlights. The sample highlights are made up for the preview: they are not the rules' answers.
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  type Board, type Figure, type Hex, DIRECTIONS, distance, figure, hexAdd, hexEq, tailFor, tileAt,
} from '@shackle/rules';
import { MAP_IDS, type MapId, loadGameData, mapById } from '../data';
import { NO_INTENT } from '../match/turnIntent';
import { attachCameraControls } from '../table/camera';
import { type FigureAnim, FigureView } from '../table/figures';
import { Highlights } from '../table/highlights';
import { boardCenter, directionVector, hexToWorld, topCenter, topY } from '../table/hexMath';
import { TableScene } from '../table/scene';
import { WOUND_COLOR, playerColor } from '../table/visualCatalog';

function mapFromQuery(): MapId {
  const id = new URLSearchParams(window.location.search).get('map');
  return (MAP_IDS as readonly string[]).includes(id ?? '') ? (id as MapId) : 'ridge';
}

/** The facing (0..5) whose direction points most nearly from `from` toward the board center. */
function facingTowardCenter(from: Hex, center: { x: number; z: number }): number {
  const w = hexToWorld(from);
  let best = 0, bestDot = -Infinity;
  for (let f = 0; f < 6; f++) {
    const d = directionVector(f);
    const dot = d.x * (center.x - w.x) + d.z * (center.z - w.z);
    if (dot > bestDot) [best, bestDot] = [f, dot];
  }
  return best;
}

/** Stands every card's figures on the board, each faction from its own zone outward (a preview layout, not a setup). */
function standEveryCard(board: Board): { figure: Figure; seat: number }[] {
  const center = boardCenter(board);
  const taken = new Set<string>();
  const key = (h: Hex): string => `${h.q},${h.r}`;
  const free = (h: Hex): boolean => {
    const t = tileAt(board, h);
    return !!t && t.feature === 'None' && !taken.has(key(h));
  };
  const placed: { figure: Figure; seat: number }[] = [];
  let id = 1;
  for (const card of loadGameData().cards.values()) {
    const seat = card.faction === 'Ironbound' ? 0 : 1;
    const zone = board.startZones[seat] ?? [];
    // The zone first, then the rest of the board by distance from the zone.
    const order = [...board.tiles.values()].map((t) => t.hex)
      .map((h) => ({ h, d: Math.min(...zone.map((z) => distance(z, h)), 99) }))
      .sort((a, b) => a.d - b.d || a.h.q - b.h.q || a.h.r - b.h.r);
    for (let n = 0; n < card.figureCount; n++) {
      for (const { h } of order) {
        if (!free(h)) continue;
        const facing = facingTowardCenter(h, center);
        if (card.size === 2) {
          const tries = [facing, ...[0, 1, 2, 3, 4, 5].filter((f) => f !== facing)];
          const f = tries.find((ff) => {
            const tail = tailFor(h, ff);
            return free(tail) && tileAt(board, tail)!.height === tileAt(board, h)!.height;
          });
          if (f === undefined) continue;
          const tail = tailFor(h, f);
          taken.add(key(h)).add(key(tail));
          placed.push({ figure: figure(id++, card.id, h, 0, tail, f), seat });
        } else {
          taken.add(key(h));
          placed.push({ figure: figure(id++, card.id, h, 0, null, facing), seat });
        }
        break;
      }
    }
  }
  return placed;
}

/** A made-up sample of every highlight round `f`, to see how they look. */
function sampleHighlights(board: Board, f: Figure, enemy: Figure | undefined, others: ReadonlySet<string>) {
  const near = [...board.tiles.values()].map((t) => t.hex)
    .filter((h) => distance(h, f.hex) <= 2 && !hexEq(h, f.hex) && !others.has(`${h.q},${h.r}`) && tileAt(board, h)!.feature === 'None');
  const ahead = [1, 2].map((k) => hexAdd(f.hex, { q: DIRECTIONS[f.facing]!.q * k, r: DIRECTIONS[f.facing]!.r * k }))
    .filter((h) => near.some((n) => hexEq(n, h)));
  const end = ahead[ahead.length - 1] ?? null;
  return {
    ...NO_INTENT.highlights,
    selected: [f.hex], reachable: near, path: ahead, facingAt: end, facing: f.facing,
    facings: end ? [0, 1, 2, 3, 4, 5].filter((d) => tileAt(board, hexAdd(end, DIRECTIONS[d]!))) : [],
    targets: enemy ? [enemy.id] : [], los: enemy ? [f.hex, enemy.hex] as [Hex, Hex] : null,
  };
}

export function BoardPreview() {
  const host = useRef<HTMLDivElement>(null);
  const [mapId] = useState(mapFromQuery);
  const [withFigures] = useState(() => new URLSearchParams(window.location.search).get('figures') === '1');
  const [hover, setHover] = useState<string>('');
  const [fps, setFps] = useState(0);

  useEffect(() => {
    const board = mapById(mapId).board;
    const table = new TableScene(host.current!);
    const terrain = table.setBoard(board);
    terrain.showZones((zone) => playerColor(zone));
    const eyeHex = board.startZones[1]?.[0] ?? board.startZones[0]?.[0];
    const controls = attachCameraControls(table.rig, table.renderer.domElement, () =>
      eyeHex ? { world: topCenter(board, eyeHex), facing: facingTowardCenter(eyeHex, boardCenter(board)) } : null);
    const views: FigureView[] = [];
    let highlights: Highlights | null = null;
    if (withFigures) {
      const cards = loadGameData().cards;
      const placed = standEveryCard(board);
      for (const { figure: f, seat } of placed) {
        const view = new FigureView(f, cards.get(f.unitId)!, playerColor(seat));
        const heads = [f.hex, ...(f.tail ? [f.tail] : [])].map((h) => topY(tileAt(board, h)!));
        view.setPose(f.hex, f.tail, f.facing, Math.max(...heads));
        table.scene.add(view);
        views.push(view);
      }
      // The sample centres on the seat-0 figure nearest the middle of the board, where there is room round it.
      const middle = boardCenter(board);
      const toMiddle = (f: Figure): number => Math.hypot(hexToWorld(f.hex).x - middle.x, hexToWorld(f.hex).z - middle.z);
      const first = placed.filter((p) => p.seat === 0 && !p.figure.tail).map((p) => p.figure)
        .sort((a, b) => toMiddle(a) - toMiddle(b))[0];
      if (first) {
        const enemy = placed.filter((p) => p.seat === 1).map((p) => p.figure)
          .sort((a, b) => distance(a.hex, first.hex) - distance(b.hex, first.hex))[0];
        const occupied = new Set(placed.flatMap((p) => [p.figure.hex, ...(p.figure.tail ? [p.figure.tail] : [])]).map((h) => `${h.q},${h.r}`));
        highlights = new Highlights(board);
        highlights.show(sampleHighlights(board, first, enemy, occupied), { figures: new Map(placed.map((p) => [p.figure.id, p.figure])) });
        table.scene.add(highlights);
        // The first unit is the active one.
        for (const v of views) if (placed.find((p) => p.figure.id === v.figureId)?.figure.unitId === first.unitId) v.setActive(true);
      }
    }
    const anims: Record<string, FigureAnim> = { '1': 'idle', '2': 'walk', '3': 'hit', '4': 'death' };
    const onKey = (e: KeyboardEvent): void => {
      const anim = anims[e.key];
      if (anim) for (const v of views) v.play(anim);
      if (e.key === 'f') for (const v of views) v.flash(WOUND_COLOR);
      if (e.key === 'h' && highlights) highlights.visible = !highlights.visible;
    };
    window.addEventListener('keydown', onKey);

    let frames = 0, elapsed = 0;
    const stop = table.onFrame((dt) => {
      controls.tick(dt);
      for (const v of views) v.tick(dt);
      frames++;
      elapsed += dt;
      if (elapsed >= 1) {
        setFps(Math.round(frames / elapsed));
        frames = 0;
        elapsed = 0;
      }
    });
    const onMove = (e: PointerEvent): void => {
      const h = table.pick(e.clientX, e.clientY);
      terrain.setHover(h);
      const t = h ? tileAt(board, h) : undefined;
      setHover(t ? `(${t.hex.q}, ${t.hex.r}) height ${t.height} ${t.terrain}${t.feature !== 'None' ? ` ${t.feature}` : ''}` +
        `${t.shrine !== 'None' ? ` ${t.shrine} shrine` : ''}${t.coffer ? ' coffer' : ''}` : '');
    };
    table.renderer.domElement.addEventListener('pointermove', onMove);
    (window as unknown as { shackleTable?: TableScene }).shackleTable = table; // for dev inspection
    (window as unknown as { shackleFigures?: FigureView[] }).shackleFigures = views;
    return () => {
      window.removeEventListener('keydown', onKey);
      for (const v of views) v.dispose();
      highlights?.dispose();
      table.renderer.domElement.removeEventListener('pointermove', onMove);
      stop();
      controls.dispose();
      table.dispose();
    };
  }, [mapId, withFigures]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000' }}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      <div style={{
        position: 'absolute', left: 12, top: 12, color: '#eadfc8', font: '14px serif', background: 'rgba(0,0,0,0.45)',
        padding: '8px 12px', borderRadius: 4, pointerEvents: 'none', lineHeight: 1.5,
      }}>
        <div><b>{mapById(mapId).name}</b> · {fps} fps</div>
        <div>Right-drag orbit · middle-drag or WASD pan · wheel zoom · hold E for eye level</div>
        {withFigures && <div>1 idle · 2 walk · 3 hit · 4 death · F flash · H highlights</div>}
        <div>{hover || ' '}</div>
      </div>
    </div>
  );
}
