import { idKind, isValidId } from '../project/ids';
import type { Pt } from './geometry';

/**
 * Careful reading of project files: each helper checks one value and says what is wrong
 * with it, in words for the console. A file that fails is kept as it is and reported.
 */

export class Bad extends Error {}

export function obj(v: unknown, what: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad(`${what} is not an object.`);
  return v as Record<string, unknown>;
}
export function arr(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw new Bad(`${what} is not a list.`);
  return v;
}
export function str(v: unknown, what: string): string {
  if (typeof v !== 'string') throw new Bad(`${what} is not text.`);
  return v;
}
export function num(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Bad(`${what} is not a number.`);
  return v;
}
export function id(v: unknown, kind: string | string[], what: string): string {
  const s = str(v, what);
  const kinds = Array.isArray(kind) ? kind : [kind];
  if (!isValidId(s) || !kinds.includes(idKind(s))) throw new Bad(`${what} (${s}) is not a ${kinds.join(' or ')} ID.`);
  return s;
}
export function optId(v: unknown, kind: string, what: string): string | null {
  return v === null || v === undefined ? null : id(v, kind, what);
}
export function point(v: unknown, what: string): Pt {
  const a = arr(v, what);
  if (a.length !== 2) throw new Bad(`${what} is not a point.`);
  return [num(a[0], what), num(a[1], what)];
}
export function color(v: unknown, what: string): string {
  const s = str(v, what);
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) throw new Bad(`${what} (${s}) is not a colour like #4f8a3c.`);
  return s.toLowerCase();
}
export function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Bad('It is not valid JSON.');
  }
}
