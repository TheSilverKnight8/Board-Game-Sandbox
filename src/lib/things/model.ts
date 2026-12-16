import { KEYWORDS } from '../lang/tokens';

/**
 * Things (SPEC: Things: pieces, cards and resources). Pieces, cards, tokens, dice and
 * tiles share one base object: a component, made from a template. The template sets the
 * kind, the physical size, the faces and the fields; each component fills in its own
 * name, tags, number of copies and field values (a row of the template's data table).
 * Resources are counts held by nodes, not objects.
 *
 * Lengths are millimetres, as on the board. Text sizes are points.
 */

/** Who sees a thing's face (SPEC: owner, everyone, no one). */
export type Visibility = 'owner' | 'everyone' | 'no_one';
export const VISIBILITIES: readonly Visibility[] = ['owner', 'everyone', 'no_one'];

/** The outline of a component, a shape element or a placeholder. */
export type Shape = 'rect' | 'ellipse' | 'hex';
export const SHAPES: readonly Shape[] = ['rect', 'ellipse', 'hex'];

/** A colour, no colour, or the colour of the seat that owns the thing. */
export type Fill = string | null;
export const SEAT_FILL = 'seat';

/** A kind (Caleb: built-in kinds plus your own). Its name part starts the IDs of its components. */
export interface Kind {
  id: string;
  name: string;
}

export const BUILTIN_KINDS: readonly Kind[] = [
  { id: 'kind.card', name: 'Card' },
  { id: 'kind.piece', name: 'Piece' },
  { id: 'kind.token', name: 'Token' },
  { id: 'kind.die', name: 'Die' },
  { id: 'kind.tile', name: 'Tile' },
];
export const isBuiltinKind = (id: string) => BUILTIN_KINDS.some((k) => k.id === id);

/**
 * Names that cannot be a kind of one's own, because IDs of other definitions, or the
 * language's built-in types (SPEC: Card, Node, Zone, Player and Stage), already start
 * with them.
 */
export const RESERVED_KIND_NAMES: ReadonlySet<string> = new Set([
  'zone', 'cell', 'node', 'channel', 'node_type', 'channel_type', 'layout', 'kind', 'template', 'resource', 'asset',
  'player', 'seat', 'stage', 'rule', 'tag', 'field', 'face', 'table', 'element', 'library',
]);

/**
 * Names a new kind cannot take since Stage 4, besides those above: game-end conditions'
 * IDs start with game_end. A kind of that name from an older project still opens.
 */
export const NEW_KIND_RESERVED: ReadonlySet<string> = new Set([...RESERVED_KIND_NAMES, 'game_end']);

/**
 * Words of the rules language (Stage 5): a kind of one of these names would make component
 * IDs (move.x) or a type name (Number) that rules cannot write, so a new kind cannot take
 * one. A kind of that name from an older project still opens.
 */
export const LANGUAGE_WORDS: ReadonlySet<string> = new Set([...KEYWORDS, 'players', 'actor', 'turn', 'game', 'number', 'text', 'yes_no', 'thing', 'list']);

/** Why a new kind (or a kind being renamed) cannot have this ID, or null. */
export function newKindProblem(kindId: string): string | null {
  const name = componentKind(kindId);
  if (NEW_KIND_RESERVED.has(name)) return `${name} cannot be a kind's name: other IDs start with it.`;
  if (LANGUAGE_WORDS.has(name)) return `${name} is a word of the rules language, so a kind cannot take it.`;
  return null;
}

/** The ID kind of a kind's components: kind.card makes card.ocean_city. */
export const componentKind = (kindId: string) => kindId.slice(kindId.indexOf('.') + 1);

export type FieldType = 'text' | 'number' | 'image';
export const FIELD_TYPES: readonly FieldType[] = ['text', 'number', 'image'];

/** A column of a template's data table. An image field holds an asset ID. */
export interface Field {
  /** Lowercase with underscores; unique in the template. Text elements name it as {key}. */
  key: string;
  name: string;
  type: FieldType;
  /** The face whose data it is (SPEC: each face can carry its own data), or null for the whole component. */
  face: string | null;
}

/** Built-in placeholders in text, besides the fields: {name}, {id} and {face}. */
export const BUILTIN_KEYS: ReadonlySet<string> = new Set(['name', 'id', 'face', 'copies', 'tags', 'visibility']);

export type Align = 'left' | 'center' | 'right';

interface ElementBase {
  /** Local to its face: e1, e2… */
  id: string;
  /** From the face's top left corner. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Text, fixed or filled from fields: "{cost} credits". */
export interface TextElement extends ElementBase {
  type: 'text';
  text: string;
  /** A font asset's ID, or null for the app's own type face. */
  font: string | null;
  /** Points. */
  size: number;
  color: string;
  align: Align;
  bold: boolean;
}

/** An image: a fixed asset, or the asset named by an image field. */
export interface ImageElement extends ElementBase {
  type: 'image';
  asset: string | null;
  field: string | null;
  fit: 'contain' | 'cover';
}

export interface ShapeElement extends ElementBase {
  type: 'shape';
  shape: Shape;
  /** A colour, `seat` for the owner's colour, or null for none. */
  fill: Fill;
  stroke: string | null;
  /** Millimetres. */
  strokeWidth: number;
  /** Corner radius of a rectangle, in millimetres. */
  corner: number;
}

export type Element = TextElement | ImageElement | ShapeElement;
export type ElementType = Element['type'];

/** One of a thing's faces (SPEC: a list of named faces with one active at a time). */
export interface Face {
  name: string;
  /** The face's colour, `seat`, or null for the template's colour. */
  background: Fill;
  elements: Element[];
}

/** A component: one row of its template's data table. */
export interface Component {
  id: string;
  name: string;
  /** How many of it the game has. */
  copies: number;
  tags: string[];
  /** Its own visibility, or null for the template's. */
  visibility: Visibility | null;
  /** Field values by field key, as typed. Image fields hold asset IDs. */
  values: Record<string, string>;
}

/** A template (SPEC: defines a layout and fields once; each component fills in its own data). */
export interface Template {
  id: string;
  name: string;
  kind: string;
  /** Physical size in millimetres. */
  size: { w: number; h: number };
  shape: Shape;
  /** Corner radius of a rectangular template, in millimetres. */
  corner: number;
  /** The colour of its placeholders and of faces with no colour of their own. */
  color: string;
  visibility: Visibility;
  fields: Field[];
  faces: Face[];
  components: Component[];
}

/** A resource (SPEC: resources are counts held by a node). */
export interface Resource {
  id: string;
  name: string;
  color: string;
  /** One of RESOURCE_ICONS, an image asset's ID, or null. */
  icon: string | null;
}

/** Built-in icons a resource can take (Lucide icon names). */
export const RESOURCE_ICONS: readonly string[] = ['coins', 'gem', 'wheat', 'trees', 'brick-wall', 'mountain', 'droplet', 'flame', 'zap', 'heart', 'star', 'shield', 'sword', 'leaf', 'fish', 'sun', 'moon', 'circle', 'square', 'triangle'];

export type AssetType = 'image' | 'font' | 'sound';

export const ASSET_EXTENSIONS: Record<AssetType, readonly string[]> = {
  image: ['png', 'jpg', 'jpeg', 'svg'],
  font: ['ttf', 'otf', 'woff', 'woff2'],
  sound: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'],
};

export function assetType(file: string): AssetType | null {
  const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase();
  for (const t of Object.keys(ASSET_EXTENSIONS) as AssetType[]) if (ASSET_EXTENSIONS[t].includes(ext)) return t;
  return null;
}

export function assetMime(file: string): string {
  const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase();
  const mimes: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml',
    ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  };
  return mimes[ext] ?? 'application/octet-stream';
}

/** An imported file (SPEC: templates point to art by asset ID, not file path). */
export interface Asset {
  id: string;
  /** Its path inside assets/. */
  file: string;
  /** A fingerprint of its bytes, so a file renamed or moved outside the app is found again. */
  hash: string;
  data: Uint8Array;
}

// ---------------------------------------------------------------------------------
// Allow and block (Caleb: kinds, specific components and tags)

export interface Rules {
  kinds: string[];
  components: string[];
  tags: string[];
}

export const noRules = (): Rules => ({ kinds: [], components: [], tags: [] });
export const rulesEmpty = (r: Rules) => r.kinds.length === 0 && r.components.length === 0 && r.tags.length === 0;

/** How a node holds its things (Caleb: the node type sets it). */
export type Holding = 'stack' | 'bag' | 'hand' | 'spread';
export const HOLDINGS: readonly Holding[] = ['stack', 'bag', 'hand', 'spread'];

/** Whether a type's allow and block lists let a component in: a block always wins; an allow list, when it has anything, must name it. */
export function admits(allow: Rules, block: Rules, kind: string, component: string, tags: readonly string[]): boolean {
  const named = (r: Rules) => r.kinds.includes(kind) || r.components.includes(component) || tags.some((t) => r.tags.includes(t));
  if (named(block)) return false;
  return rulesEmpty(allow) || named(allow);
}

// ---------------------------------------------------------------------------------
// Players and the starting setup

export interface Seat {
  name: string;
  color: string;
}

export interface Players {
  min: number;
  max: number;
  /** One per seat, up to `max`. */
  seats: Seat[];
}

export const MAX_SEATS = 12;
export const SEAT_COLORS = ['#fc3f3f', '#3d6fb6', '#d9a441', '#4f8a3c', '#7b4fa0', '#b5763a', '#5aa0c8', '#2f2f2f', '#9bbf5a', '#8a8f98', '#002657', '#e8dcc4'];

export function defaultSeat(i: number): Seat {
  return { name: `Player ${i + 1}`, color: SEAT_COLORS[i % SEAT_COLORS.length] };
}

export function defaultPlayers(): Players {
  return { min: 2, max: 4, seats: [0, 1, 2, 3].map(defaultSeat) };
}

/** Where a copy of a per-seat zone lies: its top left corner, and how far it is turned about its middle. */
export interface SeatCopy {
  x: number;
  y: number;
  degrees: number;
}

/**
 * What a node holds when the game starts (Caleb: in the editor, in Stage 3): copies of a
 * component, or every component of a template with its own number of copies.
 */
export type StartThing =
  | { component: string; copies: number; face: string | null; owner: number | null }
  | { template: string; face: string | null; owner: number | null };

/** A node's lowest and highest count of a resource (Caleb: optional limits). */
export interface Limit {
  min: number | null;
  max: number | null;
}

// ---------------------------------------------------------------------------------
// Defaults for new templates (Caleb: built-in kinds with fitting defaults)

/** Standard card sizes, in millimetres (builder's choice; see docs/decisions.md for sources). */
export const CARD_SIZES: readonly { name: string; w: number; h: number }[] = [
  { name: 'Poker', w: 63, h: 88 },
  { name: 'Bridge', w: 56, h: 87 },
  { name: 'Tarot', w: 70, h: 120 },
  { name: 'Mini', w: 44, h: 63 },
  { name: 'Mini Euro', w: 44, h: 67 },
  { name: 'Euro', w: 59, h: 92 },
  { name: 'Square', w: 63.5, h: 63.5 },
];

const face = (name: string, background: Fill = null, elements: Element[] = []): Face => ({ name, background, elements });

export function textElement(id: string, x: number, y: number, w: number, h: number, text: string, size = 12): TextElement {
  return { id, type: 'text', x, y, w, h, text, font: null, size, color: '#002657', align: 'center', bold: false };
}

/** A new template's size, shape and faces for its kind. */
export function kindDefaults(kind: string): Pick<Template, 'size' | 'shape' | 'corner' | 'faces'> {
  switch (kind) {
    case 'kind.card':
      return { size: { w: 63, h: 88 }, shape: 'rect', corner: 3, faces: [face('front'), face('back')] };
    case 'kind.piece':
      return { size: { w: 16, h: 16 }, shape: 'ellipse', corner: 0, faces: [face('top', SEAT_FILL)] };
    case 'kind.token':
      return { size: { w: 25, h: 25 }, shape: 'ellipse', corner: 0, faces: [face('front'), face('back')] };
    case 'kind.die':
      // A die starts with six faces numbered 1 to 6.
      return {
        size: { w: 16, h: 16 },
        shape: 'rect',
        corner: 2.5,
        faces: [1, 2, 3, 4, 5, 6].map((n) => face(String(n), '#faeeda', [{ ...textElement('e1', 2, 3.5, 12, 9, '{face}', 18), bold: true }])),
      };
    case 'kind.tile':
      return { size: { w: 50, h: 50 }, shape: 'rect', corner: 0, faces: [face('front'), face('back')] };
    default:
      return { size: { w: 40, h: 40 }, shape: 'rect', corner: 2, faces: [face('front')] };
  }
}

/** The colour things with `seat` take when no seat owns them. */
export const NO_SEAT_COLOR = '#8a8f98';
