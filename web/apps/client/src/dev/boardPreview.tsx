// Dev page: /?dev=board&map=ridge (or emberfrost). Draws a map on the table with its start zones tinted in seat colors,
// outlines the hex under the pointer, and lets the camera be tried: right-drag orbits, middle-drag pans, the wheel
// zooms, WASD pans, and holding E looks from the eyes of a pretend figure on the first hex of zone 1 toward the center.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Hex } from '@shackle/rules';
import { tileAt } from '@shackle/rules';
import { MAP_IDS, type MapId, mapById } from '../data';
import { attachCameraControls } from '../table/camera';
import { boardCenter, directionVector, hexToWorld, topCenter } from '../table/hexMath';
import { TableScene } from '../table/scene';
import { playerColor } from '../table/visualCatalog';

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

export function BoardPreview() {
  const host = useRef<HTMLDivElement>(null);
  const [mapId] = useState(mapFromQuery);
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
    let frames = 0, elapsed = 0;
    const stop = table.onFrame((dt) => {
      controls.tick(dt);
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
    return () => {
      table.renderer.domElement.removeEventListener('pointermove', onMove);
      stop();
      controls.dispose();
      table.dispose();
    };
  }, [mapId]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000' }}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      <div style={{
        position: 'absolute', left: 12, top: 12, color: '#eadfc8', font: '14px serif', background: 'rgba(0,0,0,0.45)',
        padding: '8px 12px', borderRadius: 4, pointerEvents: 'none', lineHeight: 1.5,
      }}>
        <div><b>{mapById(mapId).name}</b> · {fps} fps</div>
        <div>Right-drag orbit · middle-drag or WASD pan · wheel zoom · hold E for eye level</div>
        <div>{hover || ' '}</div>
      </div>
    </div>
  );
}
