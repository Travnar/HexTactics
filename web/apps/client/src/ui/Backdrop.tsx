// The board circling slowly behind the title, the menus, the draft and the online lobby.
import { useEffect, useRef } from 'preact/hooks';
import { type MapId, mapById } from '../data';
import { type BackdropFactory } from '../match/matchTable';

export function Backdrop(props: { readonly mapId: MapId; readonly make: BackdropFactory }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const b = props.make(host.current!, mapById(props.mapId).board);
    return () => b.dispose();
  }, [props.mapId]);
  return <div ref={host} class="backdrop" />;
}
