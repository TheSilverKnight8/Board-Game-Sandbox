/**
 * Lengths on the table. The canvas lays the game out at its physical size (Caleb: all
 * zones on one canvas, "a visual representation of the size and intended layout of
 * the physical game"), in centimetres or inches (Caleb: both). Every length is stored in
 * millimetres; the project's unit only sets how lengths are shown and typed, so
 * switching units loses nothing.
 */

export type Unit = 'cm' | 'in';

export const UNITS: readonly Unit[] = ['cm', 'in'];

const MM_PER: Record<Unit, number> = { cm: 10, in: 25.4 };

export const UNIT_LABEL: Record<Unit, string> = { cm: 'Centimetres', in: 'Inches' };

export function toUnit(mm: number, unit: Unit): number {
  return mm / MM_PER[unit];
}

export function fromUnit(value: number, unit: Unit): number {
  return value * MM_PER[unit];
}

/** The snapping step a new project starts with: half a centimetre, or an eighth of an inch. */
export function defaultSnap(unit: Unit): number {
  return unit === 'cm' ? 5 : 25.4 / 8;
}

function trim(n: number, digits: number): string {
  const s = n.toFixed(digits);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** A length as shown: "2.5 cm" or "1.25 in" (without the unit when `bare`). */
export function formatLength(mm: number, unit: Unit, bare = false): string {
  const v = toUnit(mm, unit);
  const text = trim(Math.abs(v) < 1e-9 ? 0 : v, unit === 'cm' ? 2 : 3);
  return bare ? text : `${text} ${unit}`;
}

/**
 * A typed length, in millimetres, or null when it cannot be read. A bare number is in
 * the project's unit; "mm", "cm", "in" or a trailing " mark say otherwise. Fractions
 * work: "1/8", "2 1/2".
 */
export function parseLength(text: string, unit: Unit): number | null {
  let s = text.trim().toLowerCase().replace(',', '.');
  let factor = MM_PER[unit];
  const suffix = /(mm|cm|in|"|″|inch|inches)$/.exec(s);
  if (suffix) {
    const u = suffix[1];
    factor = u === 'mm' ? 1 : u === 'cm' ? 10 : 25.4;
    s = s.slice(0, -u.length).trim();
  }
  let value: number;
  const mixed = /^(-?\d+(?:\.\d+)?)\s+(\d+)\/(\d+)$/.exec(s);
  const frac = /^(-?\d+)\/(\d+)$/.exec(s);
  if (mixed) {
    const whole = Number(mixed[1]);
    const part = Number(mixed[2]) / Number(mixed[3]);
    value = whole < 0 ? whole - part : whole + part;
  } else if (frac) value = Number(frac[1]) / Number(frac[2]);
  else if (/^-?(\d+(\.\d*)?|\.\d+)$/.test(s)) value = Number(s);
  else return null;
  return Number.isFinite(value) ? value * factor : null;
}

/** Grid steps that read well in each unit, in millimetres, smallest first. */
export function gridSteps(unit: Unit): number[] {
  if (unit === 'cm') return [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
  return [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 6, 12, 24, 48, 96].map((v) => v * 25.4);
}

/** The step of the canvas's dot grid: the smallest readable step at least `minPx` apart. */
export function gridStep(unit: Unit, pxPerMm: number, minPx = 12): number {
  const steps = gridSteps(unit);
  return steps.find((s) => s * pxPerMm >= minPx) ?? steps[steps.length - 1];
}
