import { UNITS, defaultSnap, type Unit } from '../board/units';
import { MAX_SEATS, defaultPlayers, defaultSeat, type Players } from '../things/model';

/**
 * The project folder (SPEC: Project files and assets): a manifest file, then a folder
 * for each kind of content. Data files are JSON, rules are script files, data tables
 * are CSV. Stage 1 sets up the folders; later stages fill them.
 */

export const PROJECT_FORMAT = 'board-game-design-sandbox';

/**
 * The manifest's format version. Changing what a project folder holds means raising
 * this and teaching `upgradeManifest` to bring older projects forward. Never break an
 * older project.
 */
export const FORMAT_VERSION = 5;

export const MANIFEST_FILE = 'manifest.json';

export type FolderKey = 'boards' | 'types' | 'templates' | 'rules' | 'tables' | 'assets';

export interface FolderSpec {
  key: FolderKey;
  /** The folder's name inside the project. */
  folder: string;
  label: string;
  /** What goes in it, in the words of the spec. */
  holds: string;
  /** The stage that starts filling it. */
  stage: number;
}

export const FOLDERS: readonly FolderSpec[] = [
  { key: 'boards', folder: 'boards', label: 'Boards', holds: 'Boards: zones, cells, nodes and channels (data files)', stage: 2 },
  { key: 'types', folder: 'types', label: 'Types', holds: 'Node and channel types, kinds and resources (data files)', stage: 2 },
  { key: 'templates', folder: 'templates', label: 'Templates', holds: 'Component templates (data files)', stage: 3 },
  { key: 'rules', folder: 'rules', label: 'Rules', holds: 'Rules (script files)', stage: 5 },
  { key: 'tables', folder: 'tables', label: 'Data tables', holds: 'Data tables (CSV)', stage: 3 },
  { key: 'assets', folder: 'assets', label: 'Assets', holds: 'Images, fonts and sounds', stage: 3 },
];

export interface Manifest {
  format: typeof PROJECT_FORMAT;
  version: number;
  /** The game's name. */
  name: string;
  /** How lengths are shown and typed (version 2). Lengths are stored in millimetres. */
  unit: Unit;
  /** The board editor's snapping step, in millimetres (version 2). */
  snap: number;
  /** The player count and the seats (version 3). */
  players: Players;
}

export class ProjectError extends Error {}

export function newManifest(name: string, unit: Unit = 'cm'): Manifest {
  return { format: PROJECT_FORMAT, version: FORMAT_VERSION, name: name.trim() || 'Untitled game', unit, snap: defaultSnap(unit), players: defaultPlayers() };
}

/** The manifest as saved: fixed key order and a final newline, so git diffs stay small. */
export function serializeManifest(m: Manifest): string {
  const players = { min: m.players.min, max: m.players.max, seats: m.players.seats.map((s) => ({ name: s.name, color: s.color })) };
  return JSON.stringify({ format: m.format, version: m.version, name: m.name, unit: m.unit, snap: Math.round(m.snap * 1000) / 1000, players }, null, 2) + '\n';
}

/** Reads a manifest, defensively. Older versions are brought forward; newer ones are refused. */
export function parseManifest(text: string): Manifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectError(`${MANIFEST_FILE} is not valid JSON.`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ProjectError(`${MANIFEST_FILE} does not hold a project.`);
  const obj = raw as Record<string, unknown>;
  if (obj.format !== PROJECT_FORMAT) throw new ProjectError(`${MANIFEST_FILE} is not a Board Game Design Sandbox project.`);
  const version = obj.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new ProjectError(`${MANIFEST_FILE} has no valid version.`);
  if (version > FORMAT_VERSION)
    throw new ProjectError(`This project was saved by a newer version of the app (format ${version}). Update the app to open it.`);
  return upgradeManifest(obj, version);
}

/**
 * Brings a manifest of any older version up to FORMAT_VERSION.
 * Version 1 (Stage 1): format, version, name.
 * Version 2 (Stage 2): adds the unit (centimetres for older projects) and the snapping step.
 * Version 3 (Stage 3): adds the players: the lowest and highest count, and each seat's
 * name and colour (2 to 4 players for older projects).
 * Version 4 (Stage 4): the manifest is the same; the project may hold stages.json (the
 * stages and the game-end conditions), and node types and start files may say what is
 * shuffled when a playtest starts. Older projects have none of these, so nothing changes
 * but the version.
 * Version 5 (Stage 5): the manifest is the same; the project may hold rules files
 * (rules/<name>.rules, and rules/<kind>/<name>.rules for rules written on a stage, a
 * type, a template or a component). Older projects have none, so nothing changes but the
 * version. Files in rules/ that do not end in .rules are left alone.
 */
function upgradeManifest(obj: Record<string, unknown>, version: number): Manifest {
  const name = typeof obj.name === 'string' && obj.name.trim() !== '' ? obj.name : 'Untitled game';
  const unit: Unit = version >= 2 && UNITS.includes(obj.unit as Unit) ? (obj.unit as Unit) : 'cm';
  const snap = version >= 2 && typeof obj.snap === 'number' && Number.isFinite(obj.snap) && obj.snap > 0 ? obj.snap : defaultSnap(unit);
  const players = version >= 3 ? readPlayers(obj.players) : defaultPlayers();
  return { format: PROJECT_FORMAT, version: FORMAT_VERSION, name, unit, snap, players };
}

/** The players as saved, made sound: whole counts from 1 to MAX_SEATS, lowest not above highest, one seat per player. */
export function readPlayers(v: unknown): Players {
  const d = defaultPlayers();
  if (!v || typeof v !== 'object') return d;
  const o = v as Record<string, unknown>;
  const count = (x: unknown, fallback: number) => (typeof x === 'number' && Number.isInteger(x) ? Math.min(MAX_SEATS, Math.max(1, x)) : fallback);
  const max = count(o.max, d.max);
  const min = Math.min(max, count(o.min, Math.min(d.min, max)));
  const given = Array.isArray(o.seats) ? o.seats : [];
  const seats = Array.from({ length: max }, (_, i) => {
    const s = given[i] as Record<string, unknown> | undefined;
    const fallback = defaultSeat(i);
    return {
      name: s && typeof s.name === 'string' && s.name.trim() ? s.name : fallback.name,
      color: s && typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s.color.toLowerCase() : fallback.color,
    };
  });
  return { min, max, seats };
}

/** Which of the project's folders a file is in, if any. */
export function folderOf(path: string): FolderSpec | undefined {
  const top = path.split('/')[0];
  return FOLDERS.find((f) => f.folder === top && path.length > top.length);
}

/** A folder name made from a game's name: no slashes, colons or leading dots. */
export function safeFolderName(name: string): string {
  const cleaned = name
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 120) || 'Untitled game';
}
