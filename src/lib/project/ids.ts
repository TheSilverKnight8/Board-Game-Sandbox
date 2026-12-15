/**
 * Stable, readable IDs (SPEC: Project files and assets), such as `card.ocean_city`: a
 * kind and a name joined by a dot, each lowercase with underscores (the naming rule
 * under Rules and scripting). The editor keeps them unique and, on a rename, updates
 * every reference, so expansions can target base definitions reliably.
 *
 * Which fields of a definition hold IDs is declared per kind (`ReferenceSchema`), not
 * guessed from values. Stages 2 and 3 declare their kinds; references inside rules
 * (scripts) are renamed through the language's parser in Stage 5.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

const PART = /^[a-z][a-z0-9_]*$/;

export function isValidId(id: string): boolean {
  const dot = id.indexOf('.');
  if (dot < 0 || id.indexOf('.', dot + 1) >= 0) return false;
  return PART.test(id.slice(0, dot)) && PART.test(id.slice(dot + 1));
}

export function idKind(id: string): string {
  return id.slice(0, id.indexOf('.'));
}

/** Why an ID cannot be used, or null if it can. */
export function idProblem(id: string, taken: ReadonlySet<string>, kind?: string): string | null {
  if (!isValidId(id)) return 'An ID is a kind and a name joined by a dot, in lowercase letters, digits and underscores, such as card.ocean_city.';
  if (kind && idKind(id) !== kind) return `This ID must start with "${kind}.".`;
  if (taken.has(id)) return `${id} is already used.`;
  return null;
}

/** An ID made from a display name: "Ocean City" as a card is card.ocean_city, or card.ocean_city_2 when taken. */
export function makeId(kind: string, name: string, taken: ReadonlySet<string>): string {
  let base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!/^[a-z]/.test(base)) base = base ? `${kind}_${base}` : kind;
  let id = `${kind}.${base}`;
  for (let n = 2; taken.has(id); n++) id = `${kind}.${base}_${n}`;
  return id;
}

/** A definition as stored: its file, its kind and its data (which holds its `id`). */
export interface Definition {
  path: string;
  kind: string;
  data: JsonObject;
}

/**
 * For each kind, the fields that hold IDs. A path is a list of keys from the top of
 * the definition's data; `*` steps into every item of a list or every value of an
 * object. A field reached by a path may hold one ID or a list of IDs.
 */
export type ReferenceSchema = Record<string, readonly (readonly string[])[]>;

function renameAt(value: Json, path: readonly string[], from: string, to: string): { value: Json; changed: boolean } {
  if (path.length === 0) {
    if (value === from) return { value: to, changed: true };
    if (Array.isArray(value) && value.includes(from)) return { value: value.map((v) => (v === from ? to : v)), changed: true };
    return { value, changed: false };
  }
  const [key, ...rest] = path;
  if (key === '*') {
    if (Array.isArray(value)) {
      let changed = false;
      const next = value.map((item) => {
        const r = renameAt(item, rest, from, to);
        changed ||= r.changed;
        return r.value;
      });
      return changed ? { value: next, changed } : { value, changed };
    }
    if (value && typeof value === 'object') {
      let changed = false;
      const next: JsonObject = {};
      for (const [k, v] of Object.entries(value)) {
        const r = renameAt(v, rest, from, to);
        changed ||= r.changed;
        next[k] = r.value;
      }
      return changed ? { value: next, changed } : { value, changed };
    }
    return { value, changed: false };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value) || !(key in value)) return { value, changed: false };
  const r = renameAt(value[key], rest, from, to);
  return r.changed ? { value: { ...value, [key]: r.value }, changed: true } : { value, changed: false };
}

export interface RenameResult {
  definitions: Definition[];
  /** Files whose definitions changed: the renamed one and every one that refers to it. */
  changedPaths: string[];
}

/**
 * Renames an ID and every reference to it. Refuses a `to` that is not valid, changes
 * kind, or is already used. Definitions are not changed in place.
 */
export function renameId(definitions: readonly Definition[], schema: ReferenceSchema, from: string, to: string): RenameResult {
  const taken = new Set(definitions.map((d) => d.data.id).filter((id): id is string => typeof id === 'string'));
  if (!taken.has(from)) throw new Error(`${from} does not exist.`);
  if (from === to) return { definitions: [...definitions], changedPaths: [] };
  taken.delete(from);
  const problem = idProblem(to, taken, idKind(from));
  if (problem) throw new Error(problem);

  const changedPaths: string[] = [];
  const next = definitions.map((def) => {
    let data = def.data;
    let changed = false;
    if (data.id === from) {
      data = { ...data, id: to };
      changed = true;
    }
    for (const path of schema[def.kind] ?? []) {
      const r = renameAt(data, path, from, to);
      if (r.changed) {
        data = r.value as JsonObject;
        changed = true;
      }
    }
    if (!changed) return def;
    changedPaths.push(def.path);
    return { ...def, data };
  });
  return { definitions: next, changedPaths };
}

/** IDs used more than once, with the files that use each. The editor shows these as problems. */
export function duplicateIds(definitions: readonly Definition[]): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  for (const def of definitions) {
    const id = def.data.id;
    if (typeof id !== 'string') continue;
    seen.set(id, [...(seen.get(id) ?? []), def.path]);
  }
  return new Map([...seen].filter(([, paths]) => paths.length > 1));
}
