/**
 * Where rules files live in a project (SPEC: Project files and assets: rules are script
 * files). The game's own rules are rules/<name>.rules; the rules written on a stage, a
 * node or channel type, a template or a component are rules/<kind>/<name>.rules, named
 * by its ID, so the file moves when the ID is renamed.
 */

export const RULES_DIR = 'rules';
export const RULES_EXT = '.rules';

export interface RulesSource {
  path: string;
  text: string;
}

/** Whether a path is a rules file the project owns. */
export function isRulesPath(path: string): boolean {
  return path.startsWith(`${RULES_DIR}/`) && path.endsWith(RULES_EXT) && path.length > RULES_DIR.length + 1 + RULES_EXT.length;
}

/** The file that holds the rules written on an ID: rules/node_type/water.rules. */
export function rulesPathFor(id: string): string {
  const dot = id.indexOf('.');
  return `${RULES_DIR}/${id.slice(0, dot)}/${id.slice(dot + 1)}${RULES_EXT}`;
}

/** The ID a rules file is written on, or null for the game's own files (and files nested too deep). */
export function rulesOwnerId(path: string): string | null {
  const rel = path.slice(RULES_DIR.length + 1, -RULES_EXT.length);
  const parts = rel.split('/');
  return parts.length === 2 ? `${parts[0]}.${parts[1]}` : null;
}

/** A game file's name without its folder and extension: rules/scoring.rules is scoring. */
export function rulesBaseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1, -RULES_EXT.length);
}

/** Run order: the game's own files first, then the files on things, each in path order. */
export function sortRulesPaths(paths: readonly string[]): string[] {
  const depth = (p: string) => p.split('/').length;
  return [...paths].sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0));
}
