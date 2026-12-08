// The only place the client picks random numbers. The rules stay deterministic for a given seed.

/** A random 64-bit seed: two random Uint32s from `crypto.getRandomValues`. */
export function randomSeed(): bigint {
  const words = crypto.getRandomValues(new Uint32Array(2));
  return (BigInt(words[0]!) << 32n) | BigInt(words[1]!);
}
