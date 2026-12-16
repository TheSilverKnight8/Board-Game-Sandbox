import { round3 } from '../board/geometry';
import { Bad, arr, color, id, num, obj, optId, parse, str } from '../board/read';
import { idKind, isValidId, makeId } from '../project/ids';
import { CsvError, parseCsv, writeCsv } from './csv';
import {
  FIELD_TYPES,
  SHAPES,
  VISIBILITIES,
  assetType,
  componentKind,
  noRules,
  type Asset,
  type Component,
  type Element,
  type Face,
  type Field,
  type FieldType,
  type Kind,
  type Limit,
  type Resource,
  type Rules,
  type Shape,
  type StartThing,
  type Template,
  type Visibility,
} from './model';

/**
 * How things are kept in the project folder (SPEC: Project files and assets):
 *
 *   types/kind/<name>.json       a kind of one's own
 *   templates/<name>.json        a template: kind, size, shape, fields and faces
 *   tables/<name>.csv            its data table: one row per component
 *   types/resource/<name>.json   a resource
 *   assets/assets.json           the asset IDs and the files they stand for
 *   assets/…                     the asset files themselves
 *   boards/<zone>.start.json     what the zone's nodes hold when the game starts
 */

const nameOf = (eid: string) => eid.slice(eid.indexOf('.') + 1);

export const KIND_FILE = /^types\/kind\/([^/]+)\.json$/;
export const RESOURCE_FILE = /^types\/resource\/([^/]+)\.json$/;
export const TEMPLATE_FILE = /^templates\/([^/]+)\.json$/;
export const TABLE_FILE = /^tables\/([^/]+)\.csv$/;
export const START_FILE = /^boards\/([^/]+)\.start\.json$/;
export const ASSET_INDEX = 'assets/assets.json';

export const kindFile = (kid: string) => `types/kind/${nameOf(kid)}.json`;
export const resourceFile = (rid: string) => `types/resource/${nameOf(rid)}.json`;
export const templateFile = (tid: string) => `templates/${nameOf(tid)}.json`;
export const tableFile = (tid: string) => `tables/${nameOf(tid)}.csv`;
export const startFile = (zid: string) => `boards/${nameOf(zid)}.start.json`;
export const assetPath = (a: { file: string }) => `assets/${a.file}`;

/** Whether a path in assets/ is an asset file (an image, a font or a sound). */
export function isAssetFile(path: string): boolean {
  return path.startsWith('assets/') && path !== ASSET_INDEX && assetType(path) !== null;
}

/**
 * A fingerprint of a file's bytes (53-bit cyrb53), so a file renamed or moved outside
 * the app is found again. It is not a security check.
 */
export function fingerprint(data: Uint8Array): string {
  let h1 = 0xdeadbeef ^ data.length;
  let h2 = 0x41c6ce57 ^ data.length;
  for (let i = 0; i < data.length; i++) {
    const c = data[i];
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

// ---------------------------------------------------------------------------------
// Writing

export function rulesJson(r: Rules) {
  const out: Record<string, string[]> = {};
  if (r.kinds.length) out.kinds = r.kinds;
  if (r.components.length) out.components = r.components;
  if (r.tags.length) out.tags = r.tags;
  return out;
}

export function kindJson(k: Kind) {
  return { id: k.id, name: k.name };
}

export function resourceJson(r: Resource) {
  return { id: r.id, name: r.name, color: r.color, icon: r.icon };
}

const rect = (e: { x: number; y: number; w: number; h: number }) => [round3(e.x), round3(e.y), round3(e.w), round3(e.h)];

function elementJson(e: Element) {
  switch (e.type) {
    case 'text':
      return { id: e.id, type: e.type, rect: rect(e), text: e.text, font: e.font, size: round3(e.size), color: e.color, align: e.align, bold: e.bold };
    case 'image':
      return { id: e.id, type: e.type, rect: rect(e), asset: e.asset, field: e.field, fit: e.fit };
    case 'shape':
      return { id: e.id, type: e.type, rect: rect(e), shape: e.shape, fill: e.fill, stroke: e.stroke, stroke_width: round3(e.strokeWidth), corner: round3(e.corner) };
  }
}

export function templateJson(t: Template) {
  return {
    id: t.id,
    name: t.name,
    kind: t.kind,
    size: [round3(t.size.w), round3(t.size.h)],
    shape: t.shape,
    corner: round3(t.corner),
    color: t.color,
    visibility: t.visibility,
    fields: t.fields.map((f) => ({ key: f.key, name: f.name, type: f.type, face: f.face })),
    faces: t.faces.map((f) => ({ name: f.name, background: f.background, elements: f.elements.map(elementJson) })),
  };
}

/** The columns of a template's table after the fixed ones: its fields, then any other columns the file had. */
export function tableColumns(t: Template): string[] {
  const keys = t.fields.map((f) => f.key);
  const extra: string[] = [];
  for (const c of t.components) for (const k of Object.keys(c.values)) if (!keys.includes(k) && !extra.includes(k)) extra.push(k);
  return [...keys, ...extra];
}

export const FIXED_COLUMNS = ['id', 'name', 'copies', 'tags', 'visibility'] as const;

export function tableCsv(t: Template): string {
  const cols = tableColumns(t);
  return writeCsv([[...FIXED_COLUMNS, ...cols], ...t.components.map((c) => [c.id, c.name, String(c.copies), c.tags.join(' '), c.visibility ?? '', ...cols.map((k) => c.values[k] ?? '')])]);
}

export function assetIndexJson(assets: readonly Asset[]) {
  return { assets: assets.map((a) => ({ id: a.id, file: a.file, hash: a.hash })) };
}

function thingJson(t: StartThing) {
  const out: Record<string, unknown> = 'component' in t ? { component: t.component, copies: t.copies } : { template: t.template };
  if (t.face !== null) out.face = t.face;
  if (t.owner !== null) out.owner = t.owner;
  return out;
}

export function limitsJson(limits: Record<string, Limit>) {
  return Object.fromEntries(Object.entries(limits).map(([r, l]) => [r, [l.min, l.max]]));
}

/** What a zone's nodes hold at the start, or null when they hold nothing. */
export function startJson(zone: { id: string; nodes: { id: string; things: StartThing[]; resources: Record<string, number>; shuffle: boolean | null }[] }) {
  const nodes = zone.nodes
    .filter((n) => n.things.length || Object.keys(n.resources).length || n.shuffle !== null)
    .map((n) => {
      const out: Record<string, unknown> = { node: n.id };
      if (n.things.length) out.things = n.things.map(thingJson);
      if (Object.keys(n.resources).length) out.resources = n.resources;
      // Since Stage 4: shuffled when a playtest starts, or not, whatever its type says.
      if (n.shuffle !== null) out.shuffle = n.shuffle;
      return out;
    });
  return nodes.length ? { zone: zone.id, nodes } : null;
}

// ---------------------------------------------------------------------------------
// Reading

function oneOf<T extends string>(v: unknown, list: readonly T[], what: string): T {
  if (typeof v !== 'string' || !list.includes(v as T)) throw new Bad(`${what} (${String(v)}) is not one of ${list.join(', ')}.`);
  return v as T;
}

const KEY = /^[a-z][a-z0-9_]*$/;

export function readRules(v: unknown, what: string): Rules {
  if (v === undefined || v === null) return noRules();
  const o = obj(v, what);
  const list = (x: unknown, w: string, check: (s: string) => boolean) =>
    arr(x ?? [], w).map((s) => {
      const t = str(s, w);
      if (!check(t)) throw new Bad(`${w} has ${t}, which is not valid.`);
      return t;
    });
  return {
    kinds: list(o.kinds, `${what} kinds`, (s) => isValidId(s) && idKind(s) === 'kind'),
    components: list(o.components, `${what} components`, isValidId),
    tags: list(o.tags, `${what} tags`, (s) => KEY.test(s)),
  };
}

export function readKind(text: string): Kind {
  const o = obj(parse(text), 'The file');
  return { id: id(o.id, 'kind', 'The kind ID'), name: str(o.name ?? '', 'The name') };
}

export function readResource(text: string): Resource {
  const o = obj(parse(text), 'The file');
  const icon = o.icon === null || o.icon === undefined ? null : str(o.icon, 'The icon');
  return { id: id(o.id, 'resource', 'The resource ID'), name: str(o.name ?? '', 'The name'), color: color(o.color ?? '#d9a441', 'The colour'), icon };
}

function readRect(v: unknown, what: string) {
  const a = arr(v, what);
  if (a.length !== 4) throw new Bad(`${what} is not [x, y, width, height].`);
  return { x: num(a[0], what), y: num(a[1], what), w: num(a[2], what), h: num(a[3], what) };
}

function readFill(v: unknown, what: string): string | null {
  if (v === null || v === undefined) return null;
  if (v === 'seat') return 'seat';
  return color(v, what);
}

function readElement(v: unknown, what: string): Element {
  const o = obj(v, what);
  const eid = str(o.id, `${what} ID`);
  const r = readRect(o.rect, `${what} (${eid}) rectangle`);
  const optStr = (x: unknown, w: string) => (x === null || x === undefined ? null : str(x, w));
  switch (o.type) {
    case 'text':
      return {
        id: eid,
        type: 'text',
        ...r,
        text: str(o.text ?? '', `${eid} text`),
        font: optId(o.font, 'asset', `${eid} font`),
        size: num(o.size ?? 12, `${eid} size`),
        color: color(o.color ?? '#002657', `${eid} colour`),
        align: oneOf(o.align ?? 'center', ['left', 'center', 'right'] as const, `${eid} alignment`),
        bold: o.bold === true,
      };
    case 'image':
      return { id: eid, type: 'image', ...r, asset: optId(o.asset, 'asset', `${eid} asset`), field: optStr(o.field, `${eid} field`), fit: oneOf(o.fit ?? 'contain', ['contain', 'cover'] as const, `${eid} fit`) };
    case 'shape':
      return {
        id: eid,
        type: 'shape',
        ...r,
        shape: oneOf(o.shape ?? 'rect', SHAPES, `${eid} shape`),
        fill: readFill(o.fill, `${eid} fill`),
        stroke: o.stroke === null || o.stroke === undefined ? null : color(o.stroke, `${eid} stroke`),
        strokeWidth: num(o.stroke_width ?? 0.5, `${eid} stroke width`),
        corner: num(o.corner ?? 0, `${eid} corner`),
      };
    default:
      throw new Bad(`${what} (${eid}) has no type (text, image or shape).`);
  }
}

export interface TableRead {
  components: Component[];
  warnings: string[];
}

/** Reads a template's data table. Columns that are not fields are kept, and written back. */
export function readTable(text: string, template: { id: string; kind: string; fields: Field[] }): TableRead {
  let rows: string[][];
  try {
    rows = parseCsv(text);
  } catch (e) {
    throw new Bad(e instanceof CsvError ? e.message : String(e));
  }
  const warnings: string[] = [];
  if (rows.length === 0) return { components: [], warnings };
  const header = rows[0].map((h) => h.trim());
  const col = (name: string) => header.indexOf(name);
  if (col('id') < 0) throw new Bad('It has no id column.');
  const fixed = new Set<string>(FIXED_COLUMNS);
  const valueCols = header.map((h, i) => ({ h, i })).filter(({ h }) => h !== '' && !fixed.has(h));
  const fieldKeys = new Set(template.fields.map((f) => f.key));
  const extra = valueCols.filter(({ h }) => !fieldKeys.has(h)).map(({ h }) => h);
  if (extra.length) warnings.push(`${template.id}: the table has columns that are not fields (${extra.join(', ')}). They are kept as they are.`);
  const kind = componentKind(template.kind);
  const seen = new Set<string>();
  const components = rows.slice(1).map((row, r) => {
    const cell = (i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
    const line = r + 2;
    const cid = cell(col('id'));
    if (!isValidId(cid) || idKind(cid) !== kind) throw new Bad(`Row ${line}: ${cid || 'an empty ID'} is not a ${kind} ID such as ${kind}.example.`);
    if (seen.has(cid)) throw new Bad(`Row ${line}: ${cid} is used twice.`);
    seen.add(cid);
    const copiesText = cell(col('copies'));
    const copies = copiesText === '' ? 1 : Number(copiesText);
    if (!Number.isInteger(copies) || copies < 0) throw new Bad(`Row ${line}: copies (${copiesText}) is not a whole number.`);
    const vis = cell(col('visibility'));
    if (vis !== '' && !VISIBILITIES.includes(vis as Visibility)) throw new Bad(`Row ${line}: visibility (${vis}) is not owner, everyone or no_one.`);
    const tags = splitTags(cell(col('tags')));
    const values: Record<string, string> = {};
    for (const { h, i } of valueCols) {
      const v = row[i] ?? '';
      if (v !== '' || !fieldKeys.has(h)) values[h] = v;
    }
    return { id: cid, name: cell(col('name')), copies, tags, visibility: vis === '' ? null : (vis as Visibility), values };
  });
  return { components, warnings };
}

/** Tags as typed: separated by spaces, commas or semicolons, in lowercase with underscores. */
export function splitTags(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\s,;]+/)) {
    const tag = part
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^[_0-9]+|_+$/g, '');
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

export function readTemplate(defText: string): Omit<Template, 'components'> {
  const o = obj(parse(defText), 'The file');
  const tid = id(o.id, 'template', 'The template ID');
  const kind = id(o.kind, 'kind', 'The kind');
  const size = arr(o.size, 'The size');
  if (size.length !== 2) throw new Bad('The size is not [width, height].');
  const w = num(size[0], 'The width');
  const h = num(size[1], 'The height');
  if (w <= 0 || h <= 0) throw new Bad('The size must be more than nothing.');
  const fields: Field[] = arr(o.fields ?? [], 'The fields').map((v) => {
    const f = obj(v, 'A field');
    const key = str(f.key, 'A field key');
    if (!KEY.test(key)) throw new Bad(`The field key ${key} is not lowercase with underscores.`);
    return { key, name: str(f.name ?? key, `${key} name`), type: oneOf(f.type ?? 'text', FIELD_TYPES, `${key} type`) as FieldType, face: f.face === null || f.face === undefined ? null : str(f.face, `${key} face`) };
  });
  const keys = new Set<string>();
  for (const f of fields) {
    if (keys.has(f.key)) throw new Bad(`The field key ${f.key} is used twice.`);
    keys.add(f.key);
  }
  const faces: Face[] = arr(o.faces ?? [], 'The faces').map((v, i) => {
    const f = obj(v, `Face ${i + 1}`);
    const name = str(f.name, `Face ${i + 1} name`);
    const elements = arr(f.elements ?? [], `${name} elements`).map((e, j) => readElement(e, `Element ${j + 1} of ${name}`));
    return { name, background: readFill(f.background, `${name} colour`), elements };
  });
  if (faces.length === 0) throw new Bad('It has no faces.');
  const names = new Set<string>();
  for (const f of faces) {
    if (names.has(f.name)) throw new Bad(`The face name ${f.name} is used twice.`);
    names.add(f.name);
  }
  return {
    id: tid,
    name: str(o.name ?? '', 'The name'),
    kind,
    size: { w, h },
    shape: oneOf(o.shape ?? 'rect', SHAPES, 'The shape') as Shape,
    corner: num(o.corner ?? 0, 'The corner'),
    color: color(o.color ?? '#8a8f98', 'The colour'),
    visibility: oneOf(o.visibility ?? 'everyone', VISIBILITIES, 'The visibility'),
    fields,
    faces,
  };
}

export function readLimits(v: unknown, what: string): Record<string, Limit> {
  if (v === undefined || v === null) return {};
  const o = obj(v, what);
  const out: Record<string, Limit> = {};
  for (const [rid, l] of Object.entries(o)) {
    if (!isValidId(rid) || idKind(rid) !== 'resource') throw new Bad(`${what} names ${rid}, which is not a resource ID.`);
    const a = arr(l, `${what} for ${rid}`);
    if (a.length !== 2) throw new Bad(`${what} for ${rid} is not [lowest, highest].`);
    const end = (x: unknown) => (x === null ? null : num(x, `${what} for ${rid}`));
    out[rid] = { min: end(a[0]), max: end(a[1]) };
  }
  return out;
}

export interface StartRead {
  zone: string;
  nodes: Map<string, { things: StartThing[]; resources: Record<string, number>; shuffle: boolean | null }>;
}

export function readStart(text: string): StartRead {
  const o = obj(parse(text), 'The file');
  const zone = id(o.zone, 'zone', 'The zone');
  const nodes = new Map<string, { things: StartThing[]; resources: Record<string, number>; shuffle: boolean | null }>();
  for (const v of arr(o.nodes ?? [], 'The nodes')) {
    const n = obj(v, 'A node');
    const nid = id(n.node, 'node', 'A node ID');
    if (nodes.has(nid)) throw new Bad(`${nid} is listed twice.`);
    const things: StartThing[] = arr(n.things ?? [], `${nid} things`).map((t) => {
      const x = obj(t, `A thing on ${nid}`);
      const face = x.face === null || x.face === undefined ? null : str(x.face, `A face on ${nid}`);
      const owner = x.owner === null || x.owner === undefined ? null : num(x.owner, `An owner on ${nid}`);
      if (owner !== null && (!Number.isInteger(owner) || owner < 1)) throw new Bad(`An owner on ${nid} (${owner}) is not a seat number.`);
      if (x.template !== undefined) return { template: id(x.template, 'template', `A template on ${nid}`), face, owner };
      const component = str(x.component, `A component on ${nid}`);
      if (!isValidId(component)) throw new Bad(`${component} on ${nid} is not an ID.`);
      const copies = num(x.copies ?? 1, `Copies on ${nid}`);
      if (!Number.isInteger(copies) || copies < 1) throw new Bad(`Copies of ${component} on ${nid} (${copies}) is not a whole number.`);
      return { component, copies, face, owner };
    });
    const resources: Record<string, number> = {};
    for (const [rid, c] of Object.entries(obj(n.resources ?? {}, `${nid} resources`))) {
      if (!isValidId(rid) || idKind(rid) !== 'resource') throw new Bad(`${nid} has ${rid}, which is not a resource ID.`);
      resources[rid] = num(c, `${nid} ${rid}`);
    }
    if (n.shuffle !== undefined && typeof n.shuffle !== 'boolean') throw new Bad(`${nid} shuffle is not true or false.`);
    nodes.set(nid, { things, resources, shuffle: typeof n.shuffle === 'boolean' ? n.shuffle : null });
  }
  return { zone, nodes };
}

export interface AssetsRead {
  assets: Asset[];
  /** IDs in the index whose files are gone. */
  missing: string[];
  warnings: string[];
}

/**
 * The project's assets: the index's entries, each with its file; a file renamed or moved
 * outside the app is found again by its bytes; files with no entry get one, with an ID
 * from their name. `index` is null when there is no index or it cannot be read.
 */
export function readAssets(files: ReadonlyMap<string, Uint8Array>, indexText: string | null): AssetsRead {
  const warnings: string[] = [];
  const entries: { id: string; file: string; hash: string }[] = [];
  if (indexText !== null) {
    const o = obj(parse(indexText), 'The file');
    const seen = new Set<string>();
    for (const v of arr(o.assets ?? [], 'The assets')) {
      const e = obj(v, 'An asset');
      const aid = id(e.id, 'asset', 'An asset ID');
      if (seen.has(aid)) throw new Bad(`${aid} is listed twice.`);
      seen.add(aid);
      entries.push({ id: aid, file: str(e.file, `${aid} file`), hash: str(e.hash ?? '', `${aid} hash`) });
    }
  }
  const onDisk = [...files.keys()].filter(isAssetFile).sort();
  const byHash = new Map<string, string[]>();
  const hashOf = new Map<string, string>();
  for (const path of onDisk) {
    const h = fingerprint(files.get(path)!);
    hashOf.set(path, h);
    byHash.set(h, [...(byHash.get(h) ?? []), path]);
  }
  const claimed = new Set<string>();
  const assets: Asset[] = [];
  const missing: string[] = [];
  for (const e of entries) {
    let path = `assets/${e.file}`;
    if (!files.has(path) || claimed.has(path)) {
      const found = (byHash.get(e.hash) ?? []).find((p) => !claimed.has(p) && !entries.some((x) => `assets/${x.file}` === p));
      if (!found) {
        missing.push(e.id);
        warnings.push(`${e.id}: its file (assets/${e.file}) is missing.`);
        continue;
      }
      warnings.push(`${e.id}: assets/${e.file} was moved or renamed to ${found}; the asset now uses it.`);
      path = found;
    }
    claimed.add(path);
    assets.push({ id: e.id, file: path.slice('assets/'.length), hash: hashOf.get(path)!, data: files.get(path)! });
  }
  const taken = new Set<string>([...entries.map((e) => e.id)]);
  for (const path of onDisk) {
    if (claimed.has(path)) continue;
    const file = path.slice('assets/'.length);
    const base = file.slice(file.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
    const aid = makeId('asset', base, taken);
    taken.add(aid);
    assets.push({ id: aid, file, hash: hashOf.get(path)!, data: files.get(path)! });
  }
  return { assets, missing, warnings };
}
