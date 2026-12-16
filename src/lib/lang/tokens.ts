/**
 * The language's words and symbols (SPEC: Rules and scripting; the keyword list approved
 * by Caleb at the start of Stage 5). Each keyword has one meaning and no synonym; symbols,
 * brackets and indentation carry the structure.
 */

export const KEYWORDS = [
  'on', 'before', 'after', 'action', 'define', 'return', 'property', 'self',
  'if', 'else', 'for', 'each', 'repeat', 'while',
  'and', 'or', 'not', 'yes', 'no', 'nothing', 'is', 'in', 'where', 'it', 'of',
  'move', 'flip', 'roll', 'shuffle', 'add', 'remove', 'to', 'from', 'note',
  'ask', 'choose', 'chosen',
  'pass', 'end', 'win', 'lose', 'refuse',
] as const;

export type Keyword = (typeof KEYWORDS)[number];
const KEYWORD_SET: ReadonlySet<string> = new Set(KEYWORDS);
export const isKeyword = (s: string): s is Keyword => KEYWORD_SET.has(s);

/** What each keyword means, for the editor's hints (the approved list's wording). */
export const KEYWORD_MEANING: Record<Keyword, string> = {
  on: 'Starts a rule that runs as the event happens; its changes are part of the event.',
  before: 'Starts a rule that runs in the response window, before the event takes effect.',
  after: 'Starts a rule that runs once the event and its on rules are done.',
  action: 'Names something a player can do, offered as a button while its if holds.',
  define: 'Names a reusable piece of rules (a library function), called by its name.',
  return: 'Ends a define here, giving back the value that follows, if any.',
  property: 'Declares a property with its type and starting value.',
  self: 'The stage, type, template or component the rules are written on.',
  if: 'Do what follows only when the condition is true.',
  else: 'What to do when the if before it is false.',
  for: 'for each: do the block once for every item of a list.',
  each: 'for each: do the block once for every item of a list.',
  repeat: 'Do the block a number of times.',
  while: 'Do the block again for as long as the condition is true (capped).',
  and: 'Both are true.',
  or: 'At least one is true.',
  not: 'The opposite.',
  yes: 'One of the two values of a YesNo.',
  no: 'One of the two values of a YesNo.',
  nothing: 'No value: no owner, or the top of an empty node.',
  is: 'Has this type (never "equals"; that is ==).',
  in: 'Is one of the items of a list.',
  where: 'Keeps only the items of a list for which the condition is true.',
  it: 'Inside where, the item being looked at.',
  of: 'In a type, what a list holds.',
  move: 'Puts things on top of another node.',
  flip: 'Changes which face is up: to the next face, or to the one named.',
  roll: 'Turns dice to faces picked by the seeded generator.',
  shuffle: "Puts a node's things in an order picked by the seeded generator.",
  add: 'Raises a resource count on a node.',
  remove: 'Lowers a resource count on a node.',
  to: 'Where a move, flip or add goes.',
  from: 'What a remove or a choose takes out of.',
  note: 'Writes a line in the log.',
  ask: 'Pauses the rules until a player answers.',
  choose: 'How many items the player picks, and from what.',
  chosen: 'What the last ask got: a list, or the one item when one is chosen.',
  pass: 'The acting player passes.',
  end: "Ends the turn, a stage's run, or the game, now.",
  win: 'These players win, and the game ends.',
  lose: 'These players lose and are out; turns skip them.',
  refuse: 'In a before rule: the event does not happen, with the reason shown.',
};

export type TokKind = 'name' | 'type' | 'keyword' | 'number' | 'text' | 'op' | 'newline' | 'indent' | 'dedent' | 'eof';

export interface Token {
  kind: TokKind;
  /** The word, symbol or number as written; a text's value without its quotes. */
  value: string;
  from: number;
  to: number;
}

export interface Problem {
  from: number;
  to: number;
  message: string;
  /** Errors stop the rules from running; warnings do not. */
  severity: 'error' | 'warning';
}

const OPS = ['==', '!=', '<=', '>=', '+=', '-=', '->', '<', '>', '=', '+', '-', '*', '/', '(', ')', '[', ']', ',', ':', '.'];

/**
 * Splits rules text into tokens. Indentation becomes indent and dedent tokens (SPEC:
 * blocks by indentation, Python style); line breaks inside brackets are ignored.
 */
export function tokenize(text: string): { tokens: Token[]; problems: Problem[] } {
  const tokens: Token[] = [];
  const problems: Problem[] = [];
  const indents = [0];
  /** Where each open bracket is; line breaks inside brackets do not end the line. */
  const open: number[] = [];
  let depth = 0;
  let i = 0;
  let lineStart = true;
  const n = text.length;
  while (i < n) {
    if (lineStart && depth === 0) {
      // Measure this line's indentation; blank and comment-only lines do not count.
      let j = i;
      let width = 0;
      let tab = -1;
      while (j < n && (text[j] === ' ' || text[j] === '\t')) {
        if (text[j] === '\t' && tab < 0) tab = j;
        width += text[j] === '\t' ? 4 : 1;
        j++;
      }
      if (j >= n || text[j] === '\n' || text[j] === '\r' || text[j] === '#') {
        while (j < n && text[j] !== '\n') j++;
        i = j < n ? j + 1 : j;
        continue;
      }
      if (tab >= 0) problems.push({ from: tab, to: tab + 1, message: 'Indent with spaces, not tabs.', severity: 'error' });
      const cur = indents[indents.length - 1];
      if (width > cur) {
        indents.push(width);
        tokens.push({ kind: 'indent', value: '', from: i, to: j });
      } else if (width < cur) {
        while (indents.length > 1 && width < indents[indents.length - 1]) {
          indents.pop();
          tokens.push({ kind: 'dedent', value: '', from: j, to: j });
        }
        if (width !== indents[indents.length - 1]) problems.push({ from: i, to: j, message: 'This line’s indentation matches no line above it.', severity: 'error' });
      }
      i = j;
      lineStart = false;
      continue;
    }
    const c = text[i];
    if (c === '\n') {
      // A bracket left open runs to the next line that starts at the margin, which begins something new.
      if (depth > 0 && /[^\s#)\]]/.test(text[i + 1] ?? '')) {
        const at = open[0];
        problems.push({ from: at, to: at + 1, message: `This ${text[at]} is not closed.`, severity: 'error' });
        open.length = 0;
        depth = 0;
      }
      if (depth === 0) tokens.push({ kind: 'newline', value: '', from: i, to: i + 1 });
      i++;
      lineStart = depth === 0;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '#') {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < n && /[0-9]/.test(text[j])) j++;
      if (text[j] === '.' && /[0-9]/.test(text[j + 1] ?? '')) {
        j++;
        while (j < n && /[0-9]/.test(text[j])) j++;
      }
      tokens.push({ kind: 'number', value: text.slice(i, j), from: i, to: j });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_]/.test(text[j])) j++;
      const word = text.slice(i, j);
      // After a dot a word is always a name: stage.roll and node.end are IDs, not keywords.
      const prev = tokens[tokens.length - 1];
      const afterDot = prev?.kind === 'op' && prev.value === '.';
      const kind: TokKind = /^[A-Z]/.test(word) ? 'type' : !afterDot && isKeyword(word) ? 'keyword' : 'name';
      tokens.push({ kind, value: word, from: i, to: j });
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let value = '';
      let closed = false;
      while (j < n && text[j] !== '\n') {
        if (text[j] === '\\' && j + 1 < n && text[j + 1] !== '\n') {
          const e = text[j + 1];
          value += e === 'n' ? '\n' : e;
          j += 2;
          continue;
        }
        if (text[j] === '"') {
          closed = true;
          j++;
          break;
        }
        value += text[j];
        j++;
      }
      if (!closed) problems.push({ from: i, to: j, message: 'This text has no closing ".', severity: 'error' });
      tokens.push({ kind: 'text', value, from: i, to: j });
      i = j;
      continue;
    }
    const op = OPS.find((o) => text.startsWith(o, i));
    if (op) {
      if (op === '(' || op === '[') {
        depth++;
        open.push(i);
      }
      if ((op === ')' || op === ']') && depth > 0) {
        depth--;
        open.pop();
      }
      tokens.push({ kind: 'op', value: op, from: i, to: i + op.length });
      i += op.length;
      continue;
    }
    problems.push({ from: i, to: i + 1, message: `${c} is not part of the language.`, severity: 'error' });
    i++;
  }
  if (tokens.length && tokens[tokens.length - 1].kind !== 'newline') tokens.push({ kind: 'newline', value: '', from: n, to: n });
  while (indents.length > 1) {
    indents.pop();
    tokens.push({ kind: 'dedent', value: '', from: n, to: n });
  }
  tokens.push({ kind: 'eof', value: '', from: n, to: n });
  return { tokens, problems };
}
