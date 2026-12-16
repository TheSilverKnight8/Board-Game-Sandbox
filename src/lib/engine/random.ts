/**
 * The engine's seeded random numbers (SPEC: all shuffles and dice go through the
 * engine's seeded generator, so the history log replays exactly).
 *
 * The generator is sfc32 ("Small Fast Counter", from the PractRand suite), and the seed
 * text is spread over its four words by xmur3 (a MurmurHash3-style string hash), both as
 * given in bryc's notes on JavaScript generators (github.com/bryc/code, jshash/PRNGs.md).
 * The state is four numbers kept in the game state, so every step is pure: the same seed
 * and the same actions give the same results.
 */

export type Rng = readonly [number, number, number, number];

/** The generator's state for a seed. */
export function seedRng(seed: string): Rng {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const next = () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
  return [next(), next(), next(), next()];
}

/** One step: a number from 0 up to (not including) 1, and the state after it. */
export function nextRandom(rng: Rng): { value: number; rng: Rng } {
  let [a, b, c, d] = rng;
  a |= 0;
  b |= 0;
  c |= 0;
  d |= 0;
  const t = (((a + b) | 0) + d) | 0;
  d = (d + 1) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  c = (c + t) | 0;
  return { value: (t >>> 0) / 4294967296, rng: [a, b, c, d] };
}

/** A whole number from 0 up to (not including) n. */
export function randomIndex(rng: Rng, n: number): { index: number; rng: Rng } {
  const r = nextRandom(rng);
  return { index: Math.min(n - 1, Math.floor(r.value * n)), rng: r.rng };
}

/** A list in a random order (Fisher–Yates), and the state after it. */
export function shuffled<T>(rng: Rng, list: readonly T[]): { list: T[]; rng: Rng } {
  const out = [...list];
  let state = rng;
  for (let i = out.length - 1; i > 0; i--) {
    const r = randomIndex(state, i + 1);
    state = r.rng;
    [out[i], out[r.index]] = [out[r.index], out[i]];
  }
  return { list: out, rng: state };
}

/** A seed for a new playtest: six digits, easy to read out and type again. */
export function newSeed(): string {
  return String(100000 + Math.floor(Math.random() * 900000));
}
