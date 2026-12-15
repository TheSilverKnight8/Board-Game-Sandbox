/** Whether an element takes typed text, so the Mac's own text undo and shortcuts apply in it. */
export function isTextEntry(el: Element | null): boolean {
  if (!el) return false;
  const h = el as HTMLElement;
  if (h.isContentEditable || h.tagName === 'TEXTAREA') return true;
  if (h.tagName !== 'INPUT') return false;
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'range', 'file'].includes((h as HTMLInputElement).type);
}

/**
 * Cmd+Z undoes and Shift+Cmd+Z (or Cmd+Y) redoes the last board edit, unless a text field
 * has focus: there the keys stay the field's own. Calling preventDefault keeps the Edit
 * menu's Undo from acting on the page as well (WebKit lets a page claim a Cmd shortcut).
 */
export function historyKey(e: KeyboardEvent): 'undo' | 'redo' | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || isTextEntry(document.activeElement)) return null;
  const k = e.key.toLowerCase();
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (k === 'y' && !e.shiftKey) return 'redo';
  return null;
}
