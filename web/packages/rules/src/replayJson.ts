// No C# counterpart: converts TS values to the exact JSON shape the replay recorder (tools/Replays/ReplayJson.cs) writes.

/**
 * Maps become plain objects with string keys (in the Map's own order), BigInt becomes a decimal string, Sets become
 * sorted arrays, and arrays and plain objects are converted element by element. Everything else is returned as is.
 * A pure shape converter: it neither reorders object keys nor drops fields.
 */
export function toReplayJson(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Map) {
    const o: Record<string, unknown> = {};
    for (const [k, v] of value) o[String(k)] = toReplayJson(v);
    return o;
  }
  if (value instanceof Set) return [...value].map(toReplayJson).sort(compareJson);
  if (Array.isArray(value)) return value.map(toReplayJson);
  if (value !== null && typeof value === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) o[k] = toReplayJson(v);
    return o;
  }
  return value;
}

function compareJson(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const x = JSON.stringify(a), y = JSON.stringify(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
