// Port helper for C# numeric semantics. C# sources: Hex.CubeRound (Math.Round), integer division in EditableMap/GameSetup.

/** C# Math.Round(double): halves round to the nearest even integer (JS Math.round rounds halves up). */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  let r: number;
  if (d < 0.5) r = f;
  else if (d > 0.5) r = f + 1;
  else r = f % 2 === 0 ? f : f + 1;
  return r === 0 && (x < 0 || Object.is(x, -0)) ? -0 : r;
}

/** C# int `/`: truncates toward zero. Never returns -0. */
export function truncDiv(a: number, b: number): number {
  return Math.trunc(a / b) + 0;
}
