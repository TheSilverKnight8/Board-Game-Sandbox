import { dist, type Pt } from '../../lib/board/geometry';
import { indexOf, nodePos, type BoardDoc, type Zone } from '../../lib/board/model';
import type { GameState } from '../../lib/engine/types';
import { seenAt, type Viewer } from '../../lib/engine/view';
import { placeFor, type World } from '../../lib/engine/world';
import type { Players } from '../../lib/things/model';
import { NODE_R, toScreen, toTable, type Xf } from './hit';
import { chipsBelow, fromCopy, layoutNode, onSlot, resourceChips, seatCopies, type Placed, type PlaySource } from './things';

/**
 * The board in a playtest: what each place holds as the viewer sees it, and what is under
 * the pointer (a thing to pick up, a resource chip, or a node).
 */

/** What every place holds and counts, as a viewer sees the game. */
export function playSource(w: World, s: GameState, viewer: Viewer): PlaySource {
  const index = indexOf(w.doc);
  const items = new Map<string, Placed[]>();
  return {
    items(node, seat) {
      const place = placeFor(w, node, seat);
      let got = items.get(place);
      if (!got) {
        got = seenAt(w, s, place, viewer).flatMap((seen) => {
          const template = index.templates.get(seen.template);
          if (!template) return [];
          const component = seen.component ? (w.components.get(seen.component)?.component ?? null) : null;
          const face = seen.face ? (template.faces.find((f) => f.name === seen.face) ?? null) : null;
          return [{ template, component, face, owner: seen.owner, faceDown: seen.faceDown }];
        });
        items.set(place, got);
      }
      return got;
    },
    counts(node, seat) {
      return s.counts[placeFor(w, node, seat)] ?? {};
    },
  };
}

export type PlayHit =
  /** A thing to pick up: its index in the place, or -1 for a bag (one at random). */
  | { kind: 'thing'; node: string; seat: number | null; index: number }
  | { kind: 'chip'; node: string; seat: number | null; resource: string }
  | { kind: 'node'; node: string; seat: number | null };

/**
 * What is under a screen point: on the zones first, then on the seats' copies of per-seat
 * zones, which lie under them. On each node, a thing comes before a resource chip, and
 * both before the node's own marker.
 */
export function playHit(doc: BoardDoc, xf: Xf, s: Pt, players: Players, src: PlaySource): PlayHit | null {
  const onZone = (z: Zone, seat: number | null, p: Pt): PlayHit | null => {
    const t = toTable(xf, p);
    for (let i = z.nodes.length - 1; i >= 0; i--) {
      const n = z.nodes[i];
      const l = layoutNode(doc, z, n, xf, src.items(n.id, seat));
      if (l)
        for (let k = l.slots.length - 1; k >= 0; k--) if (onSlot(t, l.slots[k])) return { kind: 'thing', node: n.id, seat, index: l.slots[k].index };
      for (const c of resourceChips(xf, nodePos(z, n), chipsBelow(xf, z, n, l, NODE_R), src.counts(n.id, seat)))
        if (p[0] >= c.x && p[0] <= c.x + c.w && Math.abs(p[1] - c.y) <= 8) return { kind: 'chip', node: n.id, seat, resource: c.resource };
      if (dist(toScreen(xf, nodePos(z, n)), p) <= NODE_R + 4) return { kind: 'node', node: n.id, seat };
    }
    return null;
  };
  for (let zi = doc.zones.length - 1; zi >= 0; zi--) {
    const z = doc.zones[zi];
    const hit = onZone(z, z.perSeat ? 1 : null, s);
    if (hit) return hit;
  }
  const copies = seatCopies(doc, players);
  for (let i = copies.length - 1; i >= 0; i--) {
    const c = copies[i];
    const hit = onZone(c.zone, c.seat, fromCopy(xf, c, s));
    if (hit) return hit;
  }
  return null;
}
