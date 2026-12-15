/**
 * JSON as the project saves it: two-space indents, keys in the order given, and short
 * arrays of numbers (points, rectangles) on one line, so files stay readable and a moved
 * cell changes one line in a git diff. Ends with a newline.
 */

type J = null | boolean | number | string | J[] | { [key: string]: J | undefined };

function isNumberList(v: J[]): boolean {
  return v.every((x) => typeof x === 'number');
}

function isPointList(v: J[]): boolean {
  return v.length > 0 && v.every((x) => Array.isArray(x) && x.length <= 4 && isNumberList(x));
}

function write(v: J, indent: string): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  const inner = indent + '  ';
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    if (isNumberList(v) || isPointList(v)) return JSON.stringify(v).replace(/,/g, ', ');
    if (v.every((x) => typeof x === 'string') && JSON.stringify(v).length <= 72) return JSON.stringify(v).replace(/","/g, '", "');
    return `[\n${v.map((x) => inner + write(x, inner)).join(',\n')}\n${indent}]`;
  }
  const entries = Object.entries(v).filter(([, x]) => x !== undefined) as [string, J][];
  if (entries.length === 0) return '{}';
  return `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${write(x, inner)}`).join(',\n')}\n${indent}}`;
}

export function formatJson(value: unknown): string {
  return write(value as J, '') + '\n';
}
