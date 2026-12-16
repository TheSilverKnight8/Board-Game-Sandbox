import { indexOf, type BoardDoc, type BoardNode } from '../board/model';
import { Ids, OpError, nextColour, plural, type OpResult } from '../board/opsBase';
import { dropIds, mapIds } from '../board/refs';
import { renameRuleField } from '../lang/rename';
import { idKind, isValidId, makeId } from '../project/ids';
import { splitTags } from './files';
import {
  BUILTIN_KEYS,
  newKindProblem,
  admits,
  assetType,
  componentKind,
  isBuiltinKind,
  kindDefaults,
  textElement,
  type Asset,
  type Component,
  type Element,
  type ElementType,
  type Face,
  type Field,
  type FieldType,
  type Fill,
  type Limit,
  type Resource,
  type Shape,
  type StartThing,
  type Template,
  type Visibility,
  VISIBILITIES,
} from './model';
import { fingerprint } from './files';

/**
 * Every change to things, as data, like the board's own edits (`board/ops.ts`), which
 * hands these on to `applyThingOp`. They share the board's undo history.
 */

export type ElementPatch = Partial<{
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  font: string | null;
  size: number;
  color: string;
  align: 'left' | 'center' | 'right';
  bold: boolean;
  asset: string | null;
  field: string | null;
  fit: 'contain' | 'cover';
  shape: Shape;
  fill: Fill;
  stroke: string | null;
  strokeWidth: number;
  corner: number;
}>;

export type ThingOp =
  | { op: 'add-kind'; name: string }
  | { op: 'set-kind'; id: string; name: string }
  | { op: 'delete-kind'; id: string }
  | { op: 'add-template'; kind: string; name?: string }
  | { op: 'set-template'; id: string; name?: string; kind?: string; size?: { w: number; h: number }; shape?: Shape; corner?: number; color?: string; visibility?: Visibility }
  | { op: 'duplicate-template'; id: string }
  | { op: 'delete-template'; id: string }
  | { op: 'add-field'; template: string; name: string; type?: FieldType; face?: string | null }
  | { op: 'set-field'; template: string; key: string; newKey?: string; name?: string; type?: FieldType; face?: string | null }
  | { op: 'move-field'; template: string; key: string; by: number }
  | { op: 'delete-field'; template: string; key: string }
  | { op: 'add-face'; template: string; name?: string }
  | { op: 'set-face'; template: string; face: string; name?: string; background?: Fill }
  | { op: 'move-face'; template: string; face: string; by: number }
  | { op: 'delete-face'; template: string; face: string }
  | { op: 'add-element'; template: string; face: string; type: ElementType; at?: { x: number; y: number }; asset?: string | null; field?: string | null }
  | { op: 'set-elements'; template: string; face: string; ids: string[]; patch: ElementPatch }
  | { op: 'move-elements'; template: string; face: string; ids: string[]; dx: number; dy: number }
  | { op: 'order-elements'; template: string; face: string; ids: string[]; to: 'front' | 'back' | 'forward' | 'backward' }
  | { op: 'duplicate-elements'; template: string; face: string; ids: string[]; dx: number; dy: number }
  | { op: 'delete-elements'; template: string; face: string; ids: string[] }
  | { op: 'add-component'; template: string; name?: string }
  | { op: 'set-component'; id: string; name?: string; copies?: number; tags?: string; visibility?: Visibility | null; values?: Record<string, string> }
  | { op: 'duplicate-components'; ids: string[] }
  | { op: 'delete-components'; ids: string[] }
  | { op: 'import-table'; template: string; rows: string[][] }
  | { op: 'add-resource'; name?: string }
  | { op: 'set-resource'; id: string; name?: string; color?: string; icon?: string | null }
  | { op: 'delete-resource'; id: string }
  | { op: 'import-assets'; files: { name: string; data: Uint8Array }[] }
  | { op: 'delete-asset'; id: string }
  | { op: 'add-start'; node: string; thing: StartThing; seat?: number }
  | { op: 'set-start'; node: string; things?: StartThing[]; resources?: Record<string, number>; shuffle?: boolean | null }
  | { op: 'set-limit'; node: string; resource: string; limit: Limit | null };

export const THING_OPS: ReadonlySet<string> = new Set([
  'add-kind', 'set-kind', 'delete-kind', 'add-template', 'set-template', 'duplicate-template', 'delete-template',
  'add-field', 'set-field', 'move-field', 'delete-field', 'add-face', 'set-face', 'move-face', 'delete-face',
  'add-element', 'set-elements', 'move-elements', 'order-elements', 'duplicate-elements', 'delete-elements',
  'add-component', 'set-component', 'duplicate-components', 'delete-components', 'import-table',
  'add-resource', 'set-resource', 'delete-resource', 'import-assets', 'delete-asset', 'add-start', 'set-start', 'set-limit',
]);

// ---------------------------------------------------------------------------------
// Helpers

const KEY = /^[a-z][a-z0-9_]*$/;

/** A field key from a column heading or a name: "Victory points" is victory_points. */
export function makeKey(name: string, taken: ReadonlySet<string>): string {
  let base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!/^[a-z]/.test(base)) base = base ? `field_${base}` : 'field';
  let key = base;
  for (let n = 2; taken.has(key) || BUILTIN_KEYS.has(key); n++) key = `${base}_${n}`;
  return key;
}

function templateOrThrow(doc: BoardDoc, id: string): Template {
  const t = indexOf(doc).templates.get(id);
  if (!t) throw new OpError(`${id} is not a template.`);
  return t;
}

function withTemplate(doc: BoardDoc, id: string, f: (t: Template) => Template): BoardDoc {
  templateOrThrow(doc, id);
  return { ...doc, templates: doc.templates.map((t) => (t.id === id ? f(t) : t)) };
}

function faceOrThrow(t: Template, name: string): Face {
  const f = t.faces.find((x) => x.name === name);
  if (!f) throw new OpError(`${t.name} has no face called ${name}.`);
  return f;
}

function withFace(doc: BoardDoc, template: string, face: string, f: (x: Face, t: Template) => Face): BoardDoc {
  return withTemplate(doc, template, (t) => {
    faceOrThrow(t, face);
    return { ...t, faces: t.faces.map((x) => (x.name === face ? f(x, t) : x)) };
  });
}

function withNode(doc: BoardDoc, id: string, f: (n: BoardNode) => BoardNode): BoardDoc {
  const e = indexOf(doc).entities.get(id);
  if (e?.kind !== 'node') throw new OpError(`${id} is not a node.`);
  return { ...doc, zones: doc.zones.map((z) => (z.id === e.zone.id ? { ...z, nodes: z.nodes.map((n) => (n.id === id ? f(n) : n)) } : z)) };
}

function nextElementId(face: Face, extra = 0): string {
  const n = Math.max(0, ...face.elements.map((e) => Number(e.id.replace(/^e/, '')) || 0));
  return `e${n + 1 + extra}`;
}

function renameFaceRefs(doc: BoardDoc, template: Template, from: string, to: string | null): BoardDoc {
  const ids = new Set([template.id, ...template.components.map((c) => c.id)]);
  return {
    ...doc,
    zones: doc.zones.map((z) => ({
      ...z,
      nodes: z.nodes.map((n) =>
        n.things.some((t) => t.face === from && ids.has('component' in t ? t.component : t.template))
          ? { ...n, things: n.things.map((t) => (t.face === from && ids.has('component' in t ? t.component : t.template) ? { ...t, face: to } : t)) }
          : n,
      ),
    })),
  };
}

function check(ok: boolean, why: string) {
  if (!ok) throw new OpError(why);
}

const isColour = (c: string) => /^#[0-9a-f]{6}$/i.test(c);
const isFill = (c: Fill) => c === null || c === 'seat' || isColour(c);

/** The component's things on a node for a start entry: one component's copies, or every component of a template with its own copies. */
export function startComponents(doc: BoardDoc, t: StartThing): { component: Component; template: Template; copies: number }[] {
  const index = indexOf(doc);
  if ('component' in t) {
    const c = index.components.get(t.component);
    return c ? [{ component: c.component, template: c.template, copies: t.copies }] : [];
  }
  const template = index.templates.get(t.template);
  return template ? template.components.map((component) => ({ component, template, copies: component.copies })) : [];
}

/** Why a node's type does not take a start entry, or null when it does. */
export function refusal(doc: BoardDoc, node: BoardNode, t: StartThing): string | null {
  if (!node.type) return null;
  const type = indexOf(doc).nodeTypes.get(node.type);
  if (!type) return null;
  for (const { component, template } of startComponents(doc, t))
    if (!admits(type.allow, type.block, template.kind, component.id, component.tags)) return `${type.name} nodes do not take ${component.name || component.id}.`;
  return null;
}

// ---------------------------------------------------------------------------------

export function applyThingOp(doc: BoardDoc, op: ThingOp): OpResult {
  const index = indexOf(doc);
  switch (op.op) {
    case 'add-kind': {
      const name = op.name.trim() || 'New kind';
      const id = new Ids(doc).named('kind', name);
      const problem = newKindProblem(id);
      check(!problem, problem ?? '');
      return { doc: { ...doc, kinds: [...doc.kinds, { id, name }] }, select: [id] };
    }

    case 'set-kind':
      check(!isBuiltinKind(op.id), 'The built-in kinds cannot be changed.');
      return { doc: { ...doc, kinds: doc.kinds.map((k) => (k.id === op.id ? { ...k, name: op.name.trim() || k.name } : k)) } };

    case 'delete-kind': {
      check(!isBuiltinKind(op.id), 'The built-in kinds cannot be deleted.');
      const using = doc.templates.filter((t) => t.kind === op.id);
      check(using.length === 0, `${plural(using.length, 'template')} ${using.length === 1 ? 'is' : 'are'} of this kind. Change or delete ${using.length === 1 ? 'it' : 'them'} first.`);
      return { doc: dropIds({ ...doc, kinds: doc.kinds.filter((k) => k.id !== op.id) }, new Set([op.id])), select: [] };
    }

    case 'add-template': {
      check(index.kinds.has(op.kind), `${op.kind} is not a kind.`);
      const kind = index.kinds.get(op.kind)!;
      const name = op.name?.trim() || `${kind.name} template`;
      const t: Template = {
        id: new Ids(doc).named('template', name),
        name,
        kind: op.kind,
        ...kindDefaults(op.kind),
        color: nextColour(doc.templates),
        visibility: 'everyone',
        fields: [],
        components: [],
      };
      return { doc: { ...doc, templates: [...doc.templates, t] }, select: [t.id] };
    }

    case 'set-template': {
      const t = templateOrThrow(doc, op.id);
      let next = { ...t };
      if (op.name !== undefined) next.name = op.name.trim() || t.name;
      if (op.size) {
        check(op.size.w > 0 && op.size.h > 0, 'A template needs a width and a height.');
        next.size = op.size;
      }
      if (op.shape) next.shape = op.shape;
      if (op.corner !== undefined) next.corner = Math.max(0, op.corner);
      if (op.color !== undefined) {
        check(isColour(op.color), `${op.color} is not a colour.`);
        next.color = op.color;
      }
      if (op.visibility) next.visibility = op.visibility;
      let out = withTemplate(doc, t.id, () => next);
      if (op.kind && op.kind !== t.kind) {
        check(index.kinds.has(op.kind), `${op.kind} is not a kind.`);
        next = { ...next, kind: op.kind };
        out = withTemplate(doc, t.id, () => next);
        // Its components' IDs start with the kind: card.x becomes tile.x, and every reference follows.
        const taken = new Set(index.ids);
        const map = new Map<string, string>();
        for (const c of t.components) {
          const base = c.id.slice(c.id.indexOf('.') + 1);
          let id = `${componentKind(op.kind)}.${base}`;
          for (let n = 2; taken.has(id); n++) id = `${componentKind(op.kind)}.${base}_${n}`;
          taken.add(id);
          map.set(c.id, id);
        }
        if (map.size) {
          out = mapIds(out, (id) => map.get(id) ?? id);
          return { doc: out, message: `${next.name} is now a ${index.kinds.get(op.kind)!.name.toLowerCase()}; its ${plural(map.size, 'component')} have new IDs.`, tone: 'ok' };
        }
      }
      return { doc: out };
    }

    case 'duplicate-template': {
      const t = templateOrThrow(doc, op.id);
      const ids = new Ids(doc);
      const name = `${t.name} copy`;
      const copy: Template = { ...t, id: ids.named('template', name), name, components: t.components.map((c) => ({ ...c, id: ids.named(componentKind(t.kind), c.name || 'component') })) };
      return { doc: { ...doc, templates: [...doc.templates, copy] }, select: [copy.id] };
    }

    case 'delete-template': {
      const t = templateOrThrow(doc, op.id);
      const gone = new Set([t.id, ...t.components.map((c) => c.id)]);
      return { doc: dropIds({ ...doc, templates: doc.templates.filter((x) => x.id !== t.id) }, gone), select: [] };
    }

    case 'add-field': {
      const t = templateOrThrow(doc, op.template);
      const name = op.name.trim() || 'Field';
      const key = makeKey(name, new Set(t.fields.map((f) => f.key)));
      if (op.face) faceOrThrow(t, op.face);
      const field: Field = { key, name, type: op.type ?? 'text', face: op.face ?? null };
      return { doc: withTemplate(doc, t.id, (x) => ({ ...x, fields: [...x.fields, field] })) };
    }

    case 'set-field': {
      const t = templateOrThrow(doc, op.template);
      const field = t.fields.find((f) => f.key === op.key);
      if (!field) throw new OpError(`${t.name} has no field ${op.key}.`);
      const next: Field = { ...field };
      if (op.name !== undefined) next.name = op.name.trim() || field.name;
      if (op.type) next.type = op.type;
      if (op.face !== undefined) {
        if (op.face) faceOrThrow(t, op.face);
        next.face = op.face;
      }
      let out = withTemplate(doc, t.id, (x) => ({ ...x, fields: x.fields.map((f) => (f.key === op.key ? next : f)) }));
      if (op.newKey !== undefined && op.newKey !== op.key) {
        const key = op.newKey;
        check(KEY.test(key), 'A field key is lowercase letters, digits and underscores, starting with a letter.');
        check(!BUILTIN_KEYS.has(key), `${key} is a built-in placeholder.`);
        check(!t.fields.some((f) => f.key === key), `${t.name} already has a field ${key}.`);
        const from = `{${op.key}}`;
        // Rules that read the field follow it (Stage 5).
        out = { ...out, rules: renameRuleField(doc, t.id, op.key, key) };
        out = withTemplate(out, t.id, (x) => ({
          ...x,
          fields: x.fields.map((f) => (f.key === op.key ? { ...f, key } : f)),
          faces: x.faces.map((face) => ({
            ...face,
            elements: face.elements.map((e) => (e.type === 'text' && e.text.includes(from) ? { ...e, text: e.text.split(from).join(`{${key}}`) } : e.type === 'image' && e.field === op.key ? { ...e, field: key } : e)),
          })),
          components: x.components.map((c) => {
            if (!(op.key in c.values)) return c;
            const values = { ...c.values, [key]: c.values[op.key] };
            delete values[op.key];
            return { ...c, values };
          }),
        }));
      }
      return { doc: out };
    }

    case 'move-field': {
      const t = templateOrThrow(doc, op.template);
      const i = t.fields.findIndex((f) => f.key === op.key);
      const j = Math.max(0, Math.min(t.fields.length - 1, i + op.by));
      if (i < 0 || i === j) return { doc };
      const fields = [...t.fields];
      const [f] = fields.splice(i, 1);
      fields.splice(j, 0, f);
      return { doc: withTemplate(doc, t.id, (x) => ({ ...x, fields })) };
    }

    case 'delete-field': {
      const t = templateOrThrow(doc, op.template);
      return {
        doc: withTemplate(doc, t.id, (x) => ({
          ...x,
          fields: x.fields.filter((f) => f.key !== op.key),
          faces: x.faces.map((face) => ({ ...face, elements: face.elements.map((e) => (e.type === 'image' && e.field === op.key ? { ...e, field: null } : e)) })),
          components: x.components.map((c) => {
            if (!(op.key in c.values)) return c;
            const values = { ...c.values };
            delete values[op.key];
            return { ...c, values };
          }),
        })),
      };
    }

    case 'add-face': {
      const t = templateOrThrow(doc, op.template);
      const taken = new Set(t.faces.map((f) => f.name));
      let name = op.name?.trim() || `face ${t.faces.length + 1}`;
      for (let n = 2; taken.has(name); n++) name = `${op.name?.trim() || 'face'} ${n}`;
      return { doc: withTemplate(doc, t.id, (x) => ({ ...x, faces: [...x.faces, { name, background: null, elements: [] }] })) };
    }

    case 'set-face': {
      const t = templateOrThrow(doc, op.template);
      faceOrThrow(t, op.face);
      let out = doc;
      if (op.background !== undefined) {
        check(isFill(op.background), `${op.background} is not a colour.`);
        out = withFace(out, t.id, op.face, (f) => ({ ...f, background: op.background! }));
      }
      if (op.name !== undefined && op.name.trim() !== op.face) {
        const name = op.name.trim();
        check(name !== '', 'A face needs a name.');
        check(!t.faces.some((f) => f.name === name), `${t.name} already has a face called ${name}.`);
        out = withTemplate(out, t.id, (x) => ({
          ...x,
          faces: x.faces.map((f) => (f.name === op.face ? { ...f, name } : f)),
          fields: x.fields.map((f) => (f.face === op.face ? { ...f, face: name } : f)),
        }));
        out = renameFaceRefs(out, t, op.face, name);
      }
      return { doc: out };
    }

    case 'move-face': {
      const t = templateOrThrow(doc, op.template);
      const i = t.faces.findIndex((f) => f.name === op.face);
      const j = Math.max(0, Math.min(t.faces.length - 1, i + op.by));
      if (i < 0 || i === j) return { doc };
      const faces = [...t.faces];
      const [f] = faces.splice(i, 1);
      faces.splice(j, 0, f);
      return { doc: withTemplate(doc, t.id, (x) => ({ ...x, faces })) };
    }

    case 'delete-face': {
      const t = templateOrThrow(doc, op.template);
      faceOrThrow(t, op.face);
      check(t.faces.length > 1, 'A template keeps at least one face.');
      let out = withTemplate(doc, t.id, (x) => ({ ...x, faces: x.faces.filter((f) => f.name !== op.face), fields: x.fields.map((f) => (f.face === op.face ? { ...f, face: null } : f)) }));
      out = renameFaceRefs(out, t, op.face, null);
      return { doc: out };
    }

    case 'add-element': {
      const t = templateOrThrow(doc, op.template);
      const face = faceOrThrow(t, op.face);
      const id = nextElementId(face);
      const w = op.type === 'text' ? Math.min(40, t.size.w * 0.8) : Math.min(20, t.size.w * 0.5, t.size.h * 0.5);
      const h = op.type === 'text' ? Math.min(8, t.size.h * 0.3) : w;
      const cx = op.at?.x ?? t.size.w / 2;
      const cy = op.at?.y ?? t.size.h / 2;
      const box = { x: cx - w / 2, y: cy - h / 2, w, h };
      let el: Element;
      if (op.type === 'text') el = { ...textElement(id, box.x, box.y, box.w, box.h, 'Text'), size: 10 };
      else if (op.type === 'image') el = { id, type: 'image', ...box, asset: op.asset ?? null, field: op.field ?? null, fit: 'contain' };
      else el = { id, type: 'shape', ...box, shape: 'rect', fill: '#d9a441', stroke: null, strokeWidth: 0.5, corner: 0 };
      return { doc: withFace(doc, t.id, op.face, (f) => ({ ...f, elements: [...f.elements, el] })), select: [id] };
    }

    case 'set-elements': {
      const p = op.patch;
      if (p.color !== undefined) check(isColour(p.color), `${p.color} is not a colour.`);
      if (p.fill !== undefined) check(isFill(p.fill), `${p.fill} is not a colour.`);
      if (p.stroke !== undefined && p.stroke !== null) check(isColour(p.stroke), `${p.stroke} is not a colour.`);
      if (p.w !== undefined || p.h !== undefined) check((p.w ?? 1) > 0 && (p.h ?? 1) > 0, 'An element needs a width and a height.');
      if (p.size !== undefined) check(p.size > 0, 'Text needs a size.');
      const sel = new Set(op.ids);
      return {
        doc: withFace(doc, op.template, op.face, (f) => ({
          ...f,
          elements: f.elements.map((e) => {
            if (!sel.has(e.id)) return e;
            const next = { ...e } as Record<string, unknown>;
            for (const [k, v] of Object.entries(p)) if (v !== undefined && k in e) next[k] = v;
            return next as unknown as Element;
          }),
        })),
      };
    }

    case 'move-elements': {
      const sel = new Set(op.ids);
      return { doc: withFace(doc, op.template, op.face, (f) => ({ ...f, elements: f.elements.map((e) => (sel.has(e.id) ? { ...e, x: e.x + op.dx, y: e.y + op.dy } : e)) })) };
    }

    case 'order-elements': {
      const sel = new Set(op.ids);
      return {
        doc: withFace(doc, op.template, op.face, (f) => {
          const els = [...f.elements];
          if (op.to === 'front') return { ...f, elements: [...els.filter((e) => !sel.has(e.id)), ...els.filter((e) => sel.has(e.id))] };
          if (op.to === 'back') return { ...f, elements: [...els.filter((e) => sel.has(e.id)), ...els.filter((e) => !sel.has(e.id))] };
          const step = op.to === 'forward' ? 1 : -1;
          const order = op.to === 'forward' ? [...els.keys()].reverse() : [...els.keys()];
          for (const i of order) {
            const j = i + step;
            if (sel.has(els[i].id) && j >= 0 && j < els.length && !sel.has(els[j].id)) [els[i], els[j]] = [els[j], els[i]];
          }
          return { ...f, elements: els };
        }),
      };
    }

    case 'duplicate-elements': {
      const sel = new Set(op.ids);
      const made: string[] = [];
      const out = withFace(doc, op.template, op.face, (f) => {
        const copies = f.elements.filter((e) => sel.has(e.id)).map((e, i) => {
          const id = nextElementId(f, i);
          made.push(id);
          return { ...e, id, x: e.x + op.dx, y: e.y + op.dy };
        });
        return { ...f, elements: [...f.elements, ...copies] };
      });
      return { doc: out, select: made };
    }

    case 'delete-elements': {
      const sel = new Set(op.ids);
      return { doc: withFace(doc, op.template, op.face, (f) => ({ ...f, elements: f.elements.filter((e) => !sel.has(e.id)) })), select: [] };
    }

    case 'add-component': {
      const t = templateOrThrow(doc, op.template);
      const name = op.name?.trim() || `${t.name} ${t.components.length + 1}`;
      const c: Component = { id: new Ids(doc).named(componentKind(t.kind), name), name, copies: 1, tags: [], visibility: null, values: {} };
      return { doc: withTemplate(doc, t.id, (x) => ({ ...x, components: [...x.components, c] })), select: [c.id] };
    }

    case 'set-component': {
      const found = index.components.get(op.id);
      if (!found) throw new OpError(`${op.id} is not a component.`);
      const c = found.component;
      const next: Component = { ...c };
      if (op.name !== undefined) next.name = op.name.trim();
      if (op.copies !== undefined) {
        check(Number.isInteger(op.copies) && op.copies >= 0, 'Copies is a whole number, 0 or more.');
        next.copies = op.copies;
      }
      if (op.tags !== undefined) next.tags = splitTags(op.tags);
      if (op.visibility !== undefined) next.visibility = op.visibility;
      if (op.values) {
        // An empty value is no value, as the table file reads it.
        const values = { ...c.values, ...op.values };
        for (const [k, v] of Object.entries(op.values)) if (v === '' && found.template.fields.some((f) => f.key === k)) delete values[k];
        next.values = values;
      }
      return { doc: withTemplate(doc, found.template.id, (t) => ({ ...t, components: t.components.map((x) => (x.id === c.id ? next : x)) })) };
    }

    case 'duplicate-components': {
      const ids = new Ids(doc);
      let out = doc;
      const select: string[] = [];
      for (const id of op.ids) {
        const found = indexOf(out).components.get(id);
        if (!found) continue;
        const c = found.component;
        const copy = { ...c, id: ids.named(componentKind(found.template.kind), `${c.name || 'component'} copy`), name: c.name ? `${c.name} copy` : '' };
        select.push(copy.id);
        out = withTemplate(out, found.template.id, (t) => {
          const i = t.components.findIndex((x) => x.id === c.id);
          const components = [...t.components];
          components.splice(i + 1, 0, copy);
          return { ...t, components };
        });
      }
      return { doc: out, select };
    }

    case 'delete-components': {
      const gone = new Set(op.ids);
      return { doc: dropIds({ ...doc, templates: doc.templates.map((t) => ({ ...t, components: t.components.filter((c) => !gone.has(c.id)) })) }, gone), select: [] };
    }

    case 'import-table':
      return importTable(doc, op.template, op.rows);

    case 'add-resource': {
      const name = op.name?.trim() || 'New resource';
      const r: Resource = { id: new Ids(doc).named('resource', name), name, color: nextColour(doc.resources), icon: 'circle' };
      return { doc: { ...doc, resources: [...doc.resources, r] }, select: [r.id] };
    }

    case 'set-resource': {
      check(index.resources.has(op.id), `${op.id} is not a resource.`);
      if (op.color !== undefined) check(isColour(op.color), `${op.color} is not a colour.`);
      return {
        doc: {
          ...doc,
          resources: doc.resources.map((r) =>
            r.id === op.id ? { ...r, ...(op.name !== undefined ? { name: op.name.trim() || r.name } : {}), ...(op.color !== undefined ? { color: op.color } : {}), ...(op.icon !== undefined ? { icon: op.icon } : {}) } : r,
          ),
        },
      };
    }

    case 'delete-resource':
      check(index.resources.has(op.id), `${op.id} is not a resource.`);
      return { doc: dropIds({ ...doc, resources: doc.resources.filter((r) => r.id !== op.id) }, new Set([op.id])), select: [] };

    case 'import-assets':
      return importAssets(doc, op.files);

    case 'delete-asset':
      check(index.assets.has(op.id), `${op.id} is not an asset.`);
      return { doc: dropIds({ ...doc, assets: doc.assets.filter((a) => a.id !== op.id) }, new Set([op.id])), select: [] };

    case 'add-start': {
      const e = index.entities.get(op.node);
      if (e?.kind !== 'node') throw new OpError(`${op.node} is not a node.`);
      const t = op.thing;
      check(startComponents(doc, t).length > 0 || ('template' in t && index.templates.has(t.template)), `${'component' in t ? t.component : t.template} is not in the project.`);
      const why = refusal(doc, e.node, t);
      if (why) throw new OpError(why);
      // Copies of the same component on the same face, for the same owner, add up.
      const same = e.node.things.findIndex((x) => 'component' in x && 'component' in t && x.component === t.component && x.face === t.face && x.owner === t.owner);
      const things = same >= 0 && 'component' in t ? e.node.things.map((x, i) => (i === same && 'component' in x ? { ...x, copies: x.copies + t.copies } : x)) : [...e.node.things, t];
      const what = 'component' in t ? (index.components.get(t.component)?.component.name || t.component) : `every ${index.templates.get(t.template)?.name ?? t.template}`;
      return { doc: withNode(doc, op.node, (n) => ({ ...n, things })), select: [op.node], message: `${op.node} starts with ${what}.`, tone: 'ok' };
    }

    case 'set-start': {
      const e = index.entities.get(op.node);
      if (e?.kind !== 'node') throw new OpError(`${op.node} is not a node.`);
      if (op.things) {
        for (const t of op.things) {
          if ('component' in t) check(Number.isInteger(t.copies) && t.copies >= 1, 'Copies is a whole number, 1 or more.');
          const why = refusal(doc, e.node, t);
          if (why) throw new OpError(why);
        }
      }
      if (op.resources) {
        for (const [r, n] of Object.entries(op.resources)) {
          check(index.resources.has(r), `${r} is not a resource.`);
          check(Number.isFinite(n), 'A count is a number.');
          const lim = e.node.limits[r];
          if (lim?.min != null) check(n >= lim.min, `${n} is below this node's lowest ${index.resources.get(r)!.name}, ${lim.min}.`);
          if (lim?.max != null) check(n <= lim.max, `${n} is above this node's highest ${index.resources.get(r)!.name}, ${lim.max}.`);
        }
      }
      return {
        doc: withNode(doc, op.node, (n) => ({ ...n, ...(op.things ? { things: op.things } : {}), ...(op.resources ? { resources: op.resources } : {}), ...(op.shuffle !== undefined ? { shuffle: op.shuffle } : {}) })),
      };
    }

    case 'set-limit': {
      check(index.resources.has(op.resource), `${op.resource} is not a resource.`);
      const l = op.limit;
      if (l) {
        check(l.min === null || Number.isFinite(l.min), 'The lowest count is a number.');
        check(l.max === null || Number.isFinite(l.max), 'The highest count is a number.');
        check(l.min === null || l.max === null || l.min <= l.max, 'The lowest count is above the highest.');
      }
      return {
        doc: withNode(doc, op.node, (n) => {
          const limits = { ...n.limits };
          if (l && (l.min !== null || l.max !== null)) limits[op.resource] = l;
          else delete limits[op.resource];
          return { ...n, limits };
        }),
      };
    }
  }
}

// ---------------------------------------------------------------------------------
// CSV import (SPEC: data tables support CSV import)

/**
 * Brings rows of a CSV file into a template's table. The first row names the columns:
 * id, name, copies, tags and visibility are the component's own; the rest are matched to
 * fields by key or name, and a column that matches none becomes a new field. A row whose
 * ID is in the table updates that component; any other row is added.
 */
function importTable(doc: BoardDoc, templateId: string, rows: string[][]): OpResult {
  const t = templateOrThrow(doc, templateId);
  if (rows.length < 2) throw new OpError('The file has no rows under its first line.');
  const header = rows[0].map((h) => h.trim());
  const lower = header.map((h) => h.toLowerCase());
  const own = (name: string) => lower.indexOf(name);
  const fields = [...t.fields];
  const keys = new Set(fields.map((f) => f.key));
  const colField = new Map<number, string>();
  const added: string[] = [];
  header.forEach((h, i) => {
    if (h === '' || ['id', 'name', 'copies', 'tags', 'visibility'].includes(lower[i])) return;
    const match = fields.find((f) => f.key === h || f.key === lower[i] || f.name.toLowerCase() === lower[i]);
    if (match) {
      colField.set(i, match.key);
      return;
    }
    const key = makeKey(h, keys);
    keys.add(key);
    const values = rows.slice(1).map((r) => (r[i] ?? '').trim()).filter((v) => v !== '');
    const type: FieldType = values.length > 0 && values.every((v) => Number.isFinite(Number(v))) ? 'number' : 'text';
    fields.push({ key, name: h, type, face: null });
    colField.set(i, key);
    added.push(h);
  });
  const ck = componentKind(t.kind);
  const taken = new Set(indexOf(doc).ids);
  const components = [...t.components];
  let addedRows = 0;
  let updated = 0;
  let skipped = 0;
  for (const row of rows.slice(1)) {
    const cell = (i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
    const rawId = cell(own('id'));
    const name = cell(own('name'));
    const existing = rawId ? components.findIndex((c) => c.id === rawId) : -1;
    if (existing < 0 && !rawId && !name) {
      skipped++;
      continue;
    }
    const values: Record<string, string> = {};
    for (const [i, key] of colField) values[key] = row[i] ?? '';
    const copiesText = cell(own('copies'));
    const copies = copiesText === '' ? null : Number(copiesText);
    const vis = cell(own('visibility'));
    const patch: Partial<Component> = {
      ...(own('name') >= 0 ? { name } : {}),
      ...(copies !== null && Number.isInteger(copies) && copies >= 0 ? { copies } : {}),
      ...(own('tags') >= 0 ? { tags: splitTags(cell(own('tags'))) } : {}),
      ...(own('visibility') >= 0 ? { visibility: VISIBILITIES.includes(vis as Visibility) ? (vis as Visibility) : null } : {}),
    };
    if (existing >= 0) {
      const c = components[existing];
      components[existing] = { ...c, ...patch, values: { ...c.values, ...values } };
      updated++;
    } else {
      let id = rawId && isValidId(rawId) && idKind(rawId) === ck && !taken.has(rawId) ? rawId : makeId(ck, name || rawId.replace(/^[^.]*\./, ''), taken);
      if (taken.has(id)) id = makeId(ck, name || 'component', taken);
      taken.add(id);
      components.push({ id, name, copies: 1, tags: [], visibility: null, ...patch, values });
      addedRows++;
    }
  }
  const out = withTemplate(doc, t.id, (x) => ({ ...x, fields, components }));
  const parts = [`${plural(addedRows, 'row')} added`, `${updated} updated`];
  if (skipped) parts.push(`${skipped} empty skipped`);
  return {
    doc: out,
    message: `Imported into ${t.name}: ${parts.join(', ')}.${added.length ? ` New fields: ${added.join(', ')}.` : ''}`,
    tone: 'ok',
  };
}

// ---------------------------------------------------------------------------------
// Assets

/** Adds files to assets/, each with an ID from its name. A file whose bytes are already an asset is not added twice. */
function importAssets(doc: BoardDoc, files: { name: string; data: Uint8Array }[]): OpResult {
  const ids = new Ids(doc);
  const paths = new Set(doc.assets.map((a) => a.file));
  const byHash = new Map(doc.assets.map((a) => [a.hash, a]));
  const added: Asset[] = [];
  const already: string[] = [];
  const refused: string[] = [];
  for (const f of files) {
    const name = f.name.slice(f.name.lastIndexOf('/') + 1);
    if (!assetType(name)) {
      refused.push(name);
      continue;
    }
    const hash = fingerprint(f.data);
    const same = byHash.get(hash);
    if (same) {
      already.push(`${name} (${same.id})`);
      continue;
    }
    let file = name;
    const dot = name.lastIndexOf('.');
    for (let n = 2; paths.has(file); n++) file = `${name.slice(0, dot)} ${n}${name.slice(dot)}`;
    paths.add(file);
    const a: Asset = { id: ids.named('asset', name.slice(0, dot)), file, hash, data: f.data };
    byHash.set(hash, a);
    added.push(a);
  }
  const parts: string[] = [];
  if (added.length) parts.push(`Imported ${plural(added.length, 'asset')}: ${added.map((a) => a.id).join(', ')}.`);
  if (already.length) parts.push(`Already in the project: ${already.join(', ')}.`);
  if (refused.length) parts.push(`Not an image, font or sound file: ${refused.join(', ')}.`);
  return { doc: added.length ? { ...doc, assets: [...doc.assets, ...added] } : doc, select: added.map((a) => a.id), message: parts.join(' '), tone: refused.length ? 'warn' : added.length ? 'ok' : 'info' };
}
