import type { BoardDoc } from '../board/model';
import { OpError } from '../board/opsBase';
import { fieldRef } from './env';
import { compile } from './program';
import { rulesOwnerId, rulesPathFor, type RulesSource } from './source';
import { tokenize } from './tokens';
import { kindTypeName } from './types';

/**
 * Rules follow renames and deletes, as every other reference does (`board/refs.ts`).
 * Rules name things in three ways, and each is followed:
 *
 *   IDs written in full    node.deck, stage.roll: found by their tokens, so they follow
 *                          even in a file with errors
 *   kinds' type names      Ship for kind.ship
 *   short names            p.hand for a per-seat node, n.coins for a resource, t.cost
 *                          for a field: found by the type checker, which knows what each
 *                          stands for
 *
 * A file written on something (rules/template/market.rules) moves with its owner's ID and
 * goes when its owner is deleted. Text in strings and comments is left alone.
 */

interface TextEdit {
  from: number;
  to: number;
  text: string;
}

function applyEdits(text: string, edits: TextEdit[]): string {
  const seen = new Set<number>();
  const list = edits.filter((e) => !seen.has(e.from) && seen.add(e.from)).sort((a, b) => b.from - a.from);
  let out = text;
  for (const e of list) out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}

const short = (id: string) => id.slice(id.indexOf('.') + 1);

/** Whether a rename touches a short name rules may use: a resource, a per-seat node or a field. */
function touchesShortNames(doc: BoardDoc, r: (id: string) => string): boolean {
  if (doc.resources.some((x) => r(x.id) !== x.id)) return true;
  return doc.zones.some((z) => z.perSeat && z.nodes.some((n) => r(n.id) !== n.id));
}

/** The short-name references in each file, by path, as the checker found them in `doc`. */
function shortRefs(doc: BoardDoc): Map<string, { from: number; to: number; id: string }[]> {
  const prog = compile(doc, doc.rules);
  return new Map(prog.files.map((f) => [f.path, f.refs]));
}

/** The rules with every ID passed through `r`. `doc` is the project before the rename. */
export function mapRuleIds(doc: BoardDoc, r: (id: string) => string): RulesSource[] {
  if (doc.rules.length === 0) return doc.rules;
  const types = new Map<string, string>();
  for (const k of doc.kinds) if (r(k.id) !== k.id) types.set(kindTypeName(k.id), kindTypeName(r(k.id)));
  const refs = touchesShortNames(doc, r) ? shortRefs(doc) : null;
  let changed = false;
  const out = doc.rules.map((file) => {
    const edits: TextEdit[] = [];
    const { tokens } = tokenize(file.text);
    tokens.forEach((t, i) => {
      if (t.kind === 'type' && types.has(t.value)) edits.push({ from: t.from, to: t.to, text: types.get(t.value)! });
      if (t.kind !== 'name') return;
      const prev = tokens[i - 1];
      if (prev?.kind === 'op' && prev.value === '.') return;
      const dot = tokens[i + 1];
      const rest = tokens[i + 2];
      if (dot?.kind !== 'op' || dot.value !== '.' || rest?.kind !== 'name') return;
      const id = `${t.value}.${rest.value}`;
      const to = r(id);
      if (to !== id) edits.push({ from: t.from, to: rest.to, text: to });
    });
    for (const ref of refs?.get(file.path) ?? []) {
      if (ref.id.startsWith('field:')) continue;
      const to = r(ref.id);
      if (to !== ref.id) edits.push({ from: ref.from, to: ref.to, text: short(to) });
    }
    const owner = rulesOwnerId(file.path);
    const path = owner && r(owner) !== owner ? rulesPathFor(r(owner)) : file.path;
    if (!edits.length && path === file.path) return file;
    changed = true;
    return { path, text: edits.length ? applyEdits(file.text, edits) : file.text };
  });
  if (!changed) return doc.rules;
  const paths = new Set<string>();
  for (const f of out) {
    if (paths.has(f.path)) throw new OpError(`${f.path} already exists, so the rules written on it cannot move there. Rename or delete that file first.`);
    paths.add(f.path);
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The rules without the files written on what went. */
export function dropRuleOwners(rules: RulesSource[], gone: ReadonlySet<string>): RulesSource[] {
  const kept = rules.filter((f) => {
    const owner = rulesOwnerId(f.path);
    return !owner || !gone.has(owner);
  });
  return kept.length === rules.length ? rules : kept;
}

/** The rules with a template's field key renamed where they read it. `doc` is the project before the rename. */
export function renameRuleField(doc: BoardDoc, template: string, from: string, to: string): RulesSource[] {
  if (doc.rules.length === 0) return doc.rules;
  const id = fieldRef(template, from);
  const refs = shortRefs(doc);
  let changed = false;
  const out = doc.rules.map((file) => {
    const edits = (refs.get(file.path) ?? []).filter((ref) => ref.id === id).map((ref) => ({ from: ref.from, to: ref.to, text: to }));
    if (!edits.length) return file;
    changed = true;
    return { ...file, text: applyEdits(file.text, edits) };
  });
  return changed ? out : doc.rules;
}
