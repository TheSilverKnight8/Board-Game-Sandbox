import type { BoardDoc } from '../board/model';
import { indexOf } from '../board/model';
import { usesOf } from '../board/refs';
import { assetType, BUILTIN_KINDS, type AssetType, type Players, type Template } from './model';
import { startComponents } from './ops';

/**
 * Things as the panels see them: plain data that can be sent to a panel in a window of
 * its own (asset bytes are not in it; panels ask for them by ID, `assetCache.ts`).
 */

export interface ThingsView {
  kinds: { id: string; name: string; builtin: boolean; templates: number }[];
  /** Templates whole, with their components: the component editor and the data table draw them. */
  templates: Template[];
  resources: { id: string; name: string; color: string; icon: string | null; uses: number }[];
  assets: { id: string; file: string; type: AssetType; size: number; hash: string; uses: number }[];
  players: Players;
  /** How many copies of each component the starting setup places (per-seat zones count once per seat). */
  placed: Record<string, { copies: number; nodes: string[] }>;
  /** Every node with its zone's name, for pickers. */
  nodes: { id: string; label: string; zone: string; perSeat: boolean }[];
}

export function thingsView(doc: BoardDoc, players: Players): ThingsView {
  const placed: ThingsView['placed'] = {};
  const nodes: ThingsView['nodes'] = [];
  for (const z of doc.zones) {
    const times = z.perSeat ? players.max : 1;
    for (const n of z.nodes) {
      nodes.push({ id: n.id, label: n.name ? `${n.name} (${n.id})` : n.id, zone: z.name, perSeat: z.perSeat });
      for (const t of n.things)
        for (const { component, copies } of startComponents(doc, t)) {
          const p = (placed[component.id] ??= { copies: 0, nodes: [] });
          p.copies += copies * times;
          if (!p.nodes.includes(n.id)) p.nodes.push(n.id);
        }
    }
  }
  return {
    kinds: [...BUILTIN_KINDS.map((k) => ({ ...k, builtin: true })), ...doc.kinds.map((k) => ({ ...k, builtin: false }))].map((k) => ({ ...k, templates: doc.templates.filter((t) => t.kind === k.id).length })),
    templates: doc.templates,
    resources: doc.resources.map((r) => ({ ...r, uses: usesOf(doc, r.id) })),
    assets: doc.assets.map((a) => ({ id: a.id, file: a.file, type: assetType(a.file)!, size: a.data.length, hash: a.hash, uses: usesOf(doc, a.id) })),
    players,
    placed,
    nodes,
  };
}

/** What kind of definition a things ID is, for the selection and the properties panel. */
export function thingKind(doc: BoardDoc, id: string): 'kind' | 'template' | 'component' | 'resource' | 'asset' | null {
  const index = indexOf(doc);
  if (index.kinds.has(id)) return 'kind';
  if (index.templates.has(id)) return 'template';
  if (index.components.has(id)) return 'component';
  if (index.resources.has(id)) return 'resource';
  if (index.assets.has(id)) return 'asset';
  return null;
}
