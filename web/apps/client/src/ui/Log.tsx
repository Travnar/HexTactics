// The match log (Godot Hud._log): one line per thing that happened, newest at the bottom. It follows the newest line
// unless you have scrolled up to read back.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { type Rect } from './layout';

/** One log line, optionally in a colour (a player's) and bold. Task 7's playback writes the Godot log lines. */
export type LogLine = { readonly text: string; readonly color?: string; readonly strong?: boolean };

export type LogProps = { readonly lines: readonly LogLine[]; readonly rect?: Rect };

/** How close to the bottom, in pixels, still counts as following the newest line. */
const FOLLOW_SLOP = 24;

export function Log(props: LogProps) {
  const body = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    const el = body.current;
    if (el !== null && following.current) el.scrollTop = el.scrollHeight;
  }, [props.lines.length]);
  const r = props.rect;
  return (
    <div class="panel log" style={r && { position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }}>
      <div
        ref={body}
        class="log-body"
        role="log"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget as HTMLDivElement;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_SLOP;
        }}
      >
        {props.lines.map((l) => (
          <div class={`log-line ${l.strong ? 'strong' : ''}`} style={l.color ? { color: l.color } : undefined}>{l.text}</div>
        ))}
      </div>
    </div>
  );
}
