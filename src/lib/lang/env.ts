import { indexOf, type BoardDoc } from '../board/model';
import { BUILTIN_KINDS } from '../things/model';
import { flatStages } from '../time/model';
import { kindTypeName, NAMED_TYPES, T, type Ty } from './types';

/**
 * What the project offers rules: the IDs they can name, the per-seat nodes a player has,
 * the resources a node counts, and each template's fields. Built from the design.
 */

export interface Env {
  /** Kind type names (Card, Ship) to kind IDs. */
  kindTypes: Map<string, string>;
  /** Every ID a rule can name, with its value's type. */
  ids: Map<string, Ty>;
  /** The first parts of those IDs (node, card, stage…): names no variable can take. */
  idKinds: Set<string>;
  /** Nodes in per-seat zones: a rule names a seat's copy as p.hand. */
  perSeat: Set<string>;
  /** Short names of per-seat nodes (hand) to their IDs. */
  seatNodes: Map<string, string>;
  /** Short names of resources (coins) to their IDs. */
  resources: Map<string, string>;
  /** Each template's fields, by key, with their types. */
  fields: Map<string, Map<string, Ty>>;
  templateOf: Map<string, string>;
  kindOf: Map<string, string>;
}

const short = (id: string) => id.slice(id.indexOf('.') + 1);

export function makeEnv(doc: BoardDoc): Env {
  const index = indexOf(doc);
  const kindTypes = new Map<string, string>();
  for (const k of [...BUILTIN_KINDS, ...doc.kinds]) kindTypes.set(kindTypeName(k.id), k.id);
  const ids = new Map<string, Ty>();
  const perSeat = new Set<string>();
  const seatNodes = new Map<string, string>();
  for (const z of doc.zones) {
    ids.set(z.id, T.zone);
    for (const n of z.nodes) {
      ids.set(n.id, T.node);
      if (z.perSeat) {
        perSeat.add(n.id);
        seatNodes.set(short(n.id), n.id);
      }
    }
    for (const c of z.channels) ids.set(c.id, T.channel);
  }
  for (const t of doc.nodeTypes) ids.set(t.id, T.nodeType);
  for (const t of doc.channelTypes) ids.set(t.id, T.channelType);
  for (const k of index.kinds.values()) ids.set(k.id, T.kind);
  const resources = new Map<string, string>();
  for (const r of doc.resources) {
    ids.set(r.id, T.resource);
    resources.set(short(r.id), r.id);
  }
  const fields = new Map<string, Map<string, Ty>>();
  const templateOf = new Map<string, string>();
  const kindOf = new Map<string, string>();
  for (const t of doc.templates) {
    ids.set(t.id, T.template);
    kindOf.set(t.id, t.kind);
    fields.set(t.id, new Map(t.fields.map((f) => [f.key, f.type === 'number' ? T.number : T.text])));
    for (const c of t.components) {
      ids.set(c.id, T.component);
      templateOf.set(c.id, t.id);
    }
  }
  for (const { stage } of flatStages(doc.stages)) ids.set(stage.id, T.stage);
  const idKinds = new Set([...ids.keys()].map((id) => id.slice(0, id.indexOf('.'))));
  // The ID kinds a rule might name even before the project has one.
  for (const k of ['node', 'zone', 'stage', 'resource', 'template', 'node_type', 'channel_type', 'channel', 'kind']) idKinds.add(k);
  for (const k of kindTypes.values()) idKinds.add(short(k));
  return { kindTypes, ids, idKinds, perSeat, seatNodes, resources, fields, templateOf, kindOf };
}

/** A type a rule names, or null when there is no such type. */
export function namedType(env: Env, name: string): Ty | null {
  if (NAMED_TYPES[name]) return NAMED_TYPES[name];
  const kind = env.kindTypes.get(name);
  return kind ? { k: 'thing', kind } : null;
}

export const kindName = (env: Env) => (kind: string) => {
  for (const [name, id] of env.kindTypes) if (id === kind) return name;
  return kindTypeName(kind);
};

// ---------------------------------------------------------------------------------
// What a value has: its members

export interface Member {
  ty: Ty;
  doc: string;
  /** Whether a rule can set it with =. */
  settable: boolean;
  /** Where its value comes from. */
  how: 'builtin' | 'resource' | 'seat_node' | 'field' | 'property';
  /** What the short name stands for, so a rename can follow it: resource.coins, node.hand, or fieldRef(template, key) when one template has the field. */
  ref?: string;
}

/** How a field is named in a member's `ref`. */
export const fieldRef = (template: string, key: string) => `field:${template}:${key}`;

/** A property declared by rules, with what it is declared on. */
export interface PropInfo {
  ty: Ty;
  /** What it is declared on: type names (Player, Card), game, or IDs. */
  on: { k: 'type'; ty: Ty } | { k: 'game' } | { k: 'id'; id: string };
}

const BUILTIN_MEMBERS: Partial<Record<Ty['k'], Record<string, { ty: Ty; doc: string; settable?: boolean }>>> = {
  thing: {
    node: { ty: T.node, doc: 'The node it is in.' },
    owner: { ty: T.player, doc: 'The player who owns it, or nothing. Rules can set it.', settable: true },
    face: { ty: T.text, doc: 'The name of the face that is up.' },
    faces: { ty: T.list(T.text), doc: 'The names of its faces, in order.' },
    name: { ty: T.text, doc: 'Its component’s name.' },
    component: { ty: T.component, doc: 'Its component (compare with card.harbour).' },
    template: { ty: T.template, doc: 'Its template (compare with template.market).' },
    tags: { ty: T.list(T.text), doc: 'Its component’s tags.' },
  },
  node: {
    things: { ty: T.list(T.thing), doc: 'What it holds, top first.' },
    zone: { ty: T.zone, doc: 'The zone it is in.' },
    type: { ty: T.nodeType, doc: 'Its node type, or nothing.' },
    holds: { ty: T.text, doc: 'How it holds things: "stack", "bag", "hand" or "spread".' },
    owner: { ty: T.player, doc: 'The seat whose copy it is, in a per-seat zone; else nothing.' },
    name: { ty: T.text, doc: 'Its name.' },
  },
  zone: {
    nodes: { ty: T.list(T.node), doc: 'Its nodes (every seat’s copies, in a per-seat zone).' },
    name: { ty: T.text, doc: 'Its name.' },
  },
  player: {
    name: { ty: T.text, doc: 'The seat’s name.' },
    number: { ty: T.number, doc: 'The seat’s number, from 1.' },
    out: { ty: T.yesno, doc: 'Whether the seat is out of the game.' },
  },
  stage: {
    name: { ty: T.text, doc: 'Its name.' },
    runs: { ty: T.number, doc: 'How many of its runs have started in the game.' },
    order: { ty: T.list(T.player), doc: 'The seats in the order they act, for a stage whose order is set by rules. Rules can set it.', settable: true },
  },
  turn: {
    player: { ty: T.player, doc: 'Whose turn it is.' },
    stage: { ty: T.stage, doc: 'The stage the turn is in.' },
    actions: { ty: T.number, doc: 'How many actions the turn has had.' },
  },
  channel: {
    type: { ty: T.channelType, doc: 'Its channel type, or nothing.' },
  },
  resource: { name: { ty: T.text, doc: 'Its name.' } },
  template: {
    things: { ty: T.list(T.thing), doc: 'Every thing made from it, in play.' },
    name: { ty: T.text, doc: 'Its name.' },
  },
  component: {
    things: { ty: T.list(T.thing), doc: 'Its copies in play.' },
    name: { ty: T.text, doc: 'Its name.' },
  },
  node_type: {
    nodes: { ty: T.list(T.node), doc: 'Every node of this type (every seat’s copies).' },
    name: { ty: T.text, doc: 'Its name.' },
  },
  channel_type: { name: { ty: T.text, doc: 'Its name.' } },
};

/** Whether a property declared on `on` can be on a value of type `ty`. */
export function propApplies(env: Env, on: PropInfo['on'], ty: Ty): boolean {
  if (ty.k === 'any') return true;
  if (on.k === 'game') return ty.k === 'game';
  if (on.k === 'type') {
    if (on.ty.k === 'thing' && ty.k === 'thing') return on.ty.kind === null || ty.kind === null || on.ty.kind === ty.kind;
    return on.ty.k === ty.k;
  }
  const kind = on.id.slice(0, on.id.indexOf('.'));
  const idTy = env.ids.get(on.id);
  if (!idTy) return false;
  if (idTy.k === 'template') return ty.k === 'thing' && (ty.template ? ty.template === on.id : ty.kind === null || ty.kind === env.kindOf.get(on.id));
  if (idTy.k === 'component') {
    const tpl = env.templateOf.get(on.id);
    return ty.k === 'thing' && (ty.component ? ty.component === on.id : ty.template ? ty.template === tpl : ty.kind === null || ty.kind === env.kindOf.get(tpl ?? ''));
  }
  if (kind === 'node' || idTy.k === 'node_type') return ty.k === 'node';
  if (idTy.k === 'stage') return ty.k === 'stage';
  if (idTy.k === 'zone') return ty.k === 'zone';
  if (idTy.k === 'channel_type' || idTy.k === 'channel') return ty.k === 'channel';
  return false;
}

/** A member of a value of type `ty`, or null when it has none of that name. */
export function memberOf(env: Env, props: ReadonlyMap<string, PropInfo[]>, ty: Ty, name: string): Member | null {
  const b = BUILTIN_MEMBERS[ty.k]?.[name];
  if (b) return { ty: b.ty, doc: b.doc, settable: !!b.settable, how: 'builtin' };
  if (ty.k === 'node' && env.resources.has(name)) return { ty: T.number, doc: `How many ${name} it has.`, settable: false, how: 'resource', ref: env.resources.get(name) };
  if (ty.k === 'player' && env.seatNodes.has(name)) return { ty: T.node, doc: `The seat’s own ${name} (${env.seatNodes.get(name)}).`, settable: false, how: 'seat_node', ref: env.seatNodes.get(name) };
  const declared = props.get(name)?.find((p) => propApplies(env, p.on, ty));
  if (declared) return { ty: declared.ty, doc: 'A property declared by rules.', settable: true, how: 'property' };
  if (ty.k === 'thing') {
    const templates = ty.template ? [ty.template] : [...env.fields.keys()].filter((t) => ty.kind === null || env.kindOf.get(t) === ty.kind);
    const having = templates.filter((t) => env.fields.get(t)?.has(name));
    if (having.length) {
      const t = having[0];
      return { ty: env.fields.get(t)!.get(name)!, doc: `A field of ${having.join(', ')}.`, settable: false, how: 'field', ...(having.length === 1 ? { ref: fieldRef(t, name) } : {}) };
    }
  }
  if (ty.k === 'any') return { ty: T.any, doc: '', settable: true, how: 'builtin' };
  return null;
}

/** Every member a value of type `ty` has, for completion. */
export function membersOf(env: Env, props: ReadonlyMap<string, PropInfo[]>, ty: Ty): { name: string; member: Member }[] {
  const names = new Set<string>(Object.keys(BUILTIN_MEMBERS[ty.k] ?? {}));
  if (ty.k === 'node') for (const r of env.resources.keys()) names.add(r);
  if (ty.k === 'player') for (const n of env.seatNodes.keys()) names.add(n);
  for (const [name, list] of props) if (list.some((p) => propApplies(env, p.on, ty))) names.add(name);
  if (ty.k === 'thing') {
    const templates = ty.template ? [ty.template] : [...env.fields.keys()].filter((t) => ty.kind === null || env.kindOf.get(t) === ty.kind);
    for (const t of templates) for (const key of env.fields.get(t)?.keys() ?? []) names.add(key);
  }
  return [...names].sort().flatMap((name) => {
    const member = memberOf(env, props, ty, name);
    return member ? [{ name, member }] : [];
  });
}
