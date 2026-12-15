import { makeId } from '../project/ids';
import { SWATCHES, indexOf, type BoardDoc } from './model';

/** What every edit shares: its result, its refusal, and the making of new IDs. */

export interface OpResult {
  doc: BoardDoc;
  /** What to select afterwards, when the change made or picked something. */
  select?: string[];
  /** A line for the console. */
  message?: string;
  tone?: 'info' | 'ok' | 'warn';
}

export class OpError extends Error {}

/** Makes numbered IDs such as cell.main_board_12, skipping any in use. */
export class Ids {
  private taken: Set<string>;
  private next = new Map<string, number>();
  constructor(doc: BoardDoc) {
    this.taken = new Set(indexOf(doc).ids);
  }
  numbered(kind: string, base: string): string {
    const prefix = `${kind}.${base}_`;
    let n = this.next.get(prefix) ?? 1;
    while (this.taken.has(prefix + n)) n++;
    this.next.set(prefix, n + 1);
    const out = prefix + n;
    this.taken.add(out);
    return out;
  }
  named(kind: string, name: string): string {
    const out = makeId(kind, name, this.taken);
    this.taken.add(out);
    return out;
  }
  has(id: string) {
    return this.taken.has(id);
  }
}

export function nextColour(used: readonly { color: string }[]): string {
  const taken = new Set(used.map((t) => t.color));
  return SWATCHES.find((c) => !taken.has(c)) ?? SWATCHES[used.length % SWATCHES.length];
}

export function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
