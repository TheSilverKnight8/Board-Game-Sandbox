import type { Rules, StartThing, Template } from '../things/model';
import { flatStages, mapAllStages, type GameEnd } from '../time/model';
import { dropRuleOwners, mapRuleIds } from '../lang/rename';
import type { BoardDoc } from './model';

/**
 * Every field of the project that holds an ID, in one place (the rule in
 * `project/ids.ts`: references are declared, never guessed from values). Renaming maps
 * IDs through these fields; deleting drops what pointed at what went.
 *
 *   zones        a zone's art (an asset or a component)
 *   nodes        the cell under them, their type, their resource limits and counts,
 *                and the components and templates they start with
 *   channels     their type and their two ends
 *   types        what their allow and block lists name (kinds and components)
 *   templates    their kind, image elements' assets, text elements' fonts, and the
 *                values of image fields (asset IDs)
 *   resources    an icon that is an asset
 *   saved layouts  their nodes' and channels' types
 *   stages       their own IDs; a dynamic order's track (nodes) and marker (a
 *                component or template); the node and resource that end them
 *   game ends    their own IDs; the node, resource and stage they look at, the stage
 *                they are checked at, and the node and resource whose counts are compared
 *   rules        the IDs and names they are written with, and the files written on
 *                stages, types, templates and components (`../lang/rename.ts`)
 */

const assetIcon = (icon: string | null) => !!icon && icon.startsWith('asset.');

function mapTemplate(t: Template, r: (id: string) => string): Template {
  const imageFields = t.fields.filter((f) => f.type === 'image').map((f) => f.key);
  return {
    ...t,
    id: r(t.id),
    kind: r(t.kind),
    faces: t.faces.map((f) => ({
      ...f,
      elements: f.elements.map((e) => (e.type === 'image' && e.asset ? { ...e, asset: r(e.asset) } : e.type === 'text' && e.font ? { ...e, font: r(e.font) } : e)),
    })),
    components: t.components.map((c) => {
      let values = c.values;
      for (const k of imageFields) if (values[k] && r(values[k]) !== values[k]) values = { ...values, [k]: r(values[k]) };
      return { ...c, id: r(c.id), values };
    }),
  };
}

/** The project with every ID passed through `r` (a rename, or several at once). */
export function mapIds(doc: BoardDoc, r: (id: string) => string): BoardDoc {
  const rn = (v: string | null) => (v === null ? null : r(v));
  const rules = (x: Rules): Rules => ({ kinds: x.kinds.map(r), components: x.components.map(r), tags: x.tags });
  const keys = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [r(k), v]));
  const thing = (t: StartThing): StartThing => ('component' in t ? { ...t, component: r(t.component) } : { ...t, template: r(t.template) });
  return {
    ...doc,
    zones: doc.zones.map((z) => ({
      ...z,
      id: r(z.id),
      art: rn(z.art),
      cells: z.cells.map((c) => ({ ...c, id: r(c.id) })),
      nodes: z.nodes.map((n) => ({
        ...n,
        id: r(n.id),
        type: rn(n.type),
        anchor: n.anchor.at === 'free' ? n.anchor : { ...n.anchor, cell: r(n.anchor.cell) },
        limits: keys(n.limits),
        resources: keys(n.resources),
        things: n.things.map(thing),
      })),
      channels: z.channels.map((c) => ({ ...c, id: r(c.id), type: rn(c.type), from: r(c.from), to: r(c.to) })),
    })),
    nodeTypes: doc.nodeTypes.map((t) => ({ ...t, id: r(t.id), allow: rules(t.allow), block: rules(t.block) })),
    channelTypes: doc.channelTypes.map((t) => ({ ...t, id: r(t.id), allow: rules(t.allow), block: rules(t.block) })),
    layouts: doc.layouts.map((l) => ({
      ...l,
      id: r(l.id),
      nodes: l.nodes.map((n) => ({ ...n, type: rn(n.type) })),
      channels: l.channels.map((c) => ({ ...c, type: rn(c.type) })),
    })),
    kinds: doc.kinds.map((k) => ({ ...k, id: r(k.id) })),
    templates: doc.templates.map((t) => mapTemplate(t, r)),
    resources: doc.resources.map((x) => ({ ...x, id: r(x.id), icon: assetIcon(x.icon) ? r(x.icon!) : x.icon })),
    assets: doc.assets.map((a) => ({ ...a, id: r(a.id) })),
    stages: mapAllStages(doc.stages, (s) => ({
      ...s,
      id: r(s.id),
      track: s.track.map(r),
      marker: rn(s.marker),
      end: { ...s.end, node: rn(s.end.node), resource: rn(s.end.resource) },
    })),
    gameEnds: doc.gameEnds.map((g) => ({
      ...g,
      id: r(g.id),
      node: rn(g.node),
      resource: rn(g.resource),
      stage: rn(g.stage),
      check: rn(g.check),
      scoreNode: rn(g.scoreNode),
      scoreResource: rn(g.scoreResource),
    })),
    rules: mapRuleIds(doc, r),
  };
}

/**
 * The project with references to `gone` dropped: a node or channel loses a type that
 * went, a node the things and counts that went, an element its asset or font, a zone its
 * art, a list the names that went. Definitions themselves are removed by the caller.
 */
export function dropIds(doc: BoardDoc, gone: ReadonlySet<string>): BoardDoc {
  if (gone.size === 0) return doc;
  const keep = (id: string) => !gone.has(id);
  const or = (v: string | null) => (v !== null && gone.has(v) ? null : v);
  const rules = (x: Rules): Rules => ({ kinds: x.kinds.filter(keep), components: x.components.filter(keep), tags: x.tags });
  const keys = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => keep(k)));
  return {
    ...doc,
    zones: doc.zones.map((z) => ({
      ...z,
      art: or(z.art),
      nodes: z.nodes.map((n) => ({
        ...n,
        type: or(n.type),
        limits: keys(n.limits),
        resources: keys(n.resources),
        things: n.things.filter((t) => keep('component' in t ? t.component : t.template)),
      })),
      channels: z.channels.map((c) => ({ ...c, type: or(c.type) })),
    })),
    nodeTypes: doc.nodeTypes.map((t) => ({ ...t, allow: rules(t.allow), block: rules(t.block) })),
    channelTypes: doc.channelTypes.map((t) => ({ ...t, allow: rules(t.allow), block: rules(t.block) })),
    layouts: doc.layouts.map((l) => ({ ...l, nodes: l.nodes.map((n) => ({ ...n, type: or(n.type) })), channels: l.channels.map((c) => ({ ...c, type: or(c.type) })) })),
    templates: doc.templates.map((t) => {
      const imageFields = t.fields.filter((f) => f.type === 'image').map((f) => f.key);
      return {
        ...t,
        faces: t.faces.map((f) => ({
          ...f,
          elements: f.elements.map((e) => (e.type === 'image' && e.asset && gone.has(e.asset) ? { ...e, asset: null } : e.type === 'text' && e.font && gone.has(e.font) ? { ...e, font: null } : e)),
        })),
        components: t.components.map((c) => {
          let values = c.values;
          for (const k of imageFields) if (values[k] && gone.has(values[k])) values = { ...values, [k]: '' };
          return values === c.values ? c : { ...c, values };
        }),
      };
    }),
    resources: doc.resources.map((x) => (x.icon && gone.has(x.icon) ? { ...x, icon: null } : x)),
    stages: mapAllStages(doc.stages, (s) => ({
      ...s,
      track: s.track.filter(keep),
      marker: or(s.marker),
      end: { ...s.end, node: or(s.end.node), resource: or(s.end.resource) },
    })),
    gameEnds: doc.gameEnds.map(
      (g): GameEnd => ({ ...g, node: or(g.node), resource: or(g.resource), stage: or(g.stage), check: or(g.check), scoreNode: or(g.scoreNode), scoreResource: or(g.scoreResource) }),
    ),
    rules: dropRuleOwners(doc.rules, gone),
  };
}

/** How many places refer to an ID (a type, a component, a template, a resource or an asset), for asking before deleting it. */
export function usesOf(doc: BoardDoc, id: string): number {
  let n = 0;
  const count = (v: unknown) => {
    if (v === id) n++;
  };
  for (const z of doc.zones) {
    count(z.art);
    for (const node of z.nodes) {
      count(node.type);
      if (id in node.limits) n++;
      if (id in node.resources) n++;
      for (const t of node.things) count('component' in t ? t.component : t.template);
    }
    for (const c of z.channels) count(c.type);
  }
  for (const t of [...doc.nodeTypes, ...doc.channelTypes]) for (const list of [t.allow, t.block]) for (const v of [...list.kinds, ...list.components]) count(v);
  for (const t of doc.templates) {
    count(t.kind);
    const imageFields = t.fields.filter((f) => f.type === 'image').map((f) => f.key);
    for (const f of t.faces) for (const e of f.elements) count(e.type === 'image' ? e.asset : e.type === 'text' ? e.font : null);
    for (const c of t.components) for (const k of imageFields) count(c.values[k]);
  }
  for (const r of doc.resources) count(r.icon);
  for (const { stage } of flatStages(doc.stages)) {
    for (const t of stage.track) count(t);
    count(stage.marker);
    count(stage.end.node);
    count(stage.end.resource);
  }
  for (const g of doc.gameEnds) for (const v of [g.node, g.resource, g.stage, g.check, g.scoreNode, g.scoreResource]) count(v);
  return n;
}
