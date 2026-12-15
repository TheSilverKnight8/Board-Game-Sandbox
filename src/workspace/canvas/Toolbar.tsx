import { Grid3x3, Hexagon, Magnet, MousePointer2, Redo2, Spline, Square, Undo2, Circle } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, Select } from '../../components/ui';
import { redo, undo, openGenerator } from '../../lib/boardActions';
import { TOOLS, editor, useEditor, type Tool } from '../../lib/editorState';
import { useApp } from '../../lib/store';

const ICONS: Record<Tool, ReactNode> = {
  select: <MousePointer2 className="size-4" />,
  zone: <Square className="size-4" />,
  cell: <Hexagon className="size-4" />,
  node: <Circle className="size-4" />,
  channel: <Spline className="size-4" />,
};

function Btn({ label, pressed, onClick, disabled, children }: { label: string; pressed?: boolean; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'flex size-8 items-center justify-center rounded-lg transition disabled:opacity-35',
        pressed ? 'bg-navy text-on-accent' : 'text-ink hover:bg-raised',
      )}
    >
      {children}
    </button>
  );
}

/** The board editor's toolbar, over the top-left of the canvas. */
export function Toolbar({ left, targetZone, poly }: { left: number; targetZone: string | null; poly: number }) {
  const ed = useEditor((e) => e);
  const canUndo = useApp((s) => s.history.past.length > 0);
  const canRedo = useApp((s) => s.history.future.length > 0);
  const nodeTypes = useApp((s) => s.board?.nodeTypes ?? []);
  const channelTypes = useApp((s) => s.board?.channelTypes ?? []);
  const tool = TOOLS.find((t) => t.tool === ed.tool)!;

  let hint = tool.hint;
  if (ed.placing) hint = 'Click in a zone to place the layout (Shift keeps placing). [ and ] turn it; Escape stops.';
  else if (ed.tool === 'cell' && poly > 0) hint = `${poly} corner${poly === 1 ? '' : 's'}. Click the first corner or press Return to finish; Backspace takes back a corner; Escape stops.`;

  return (
    <div className="chrome pointer-events-none absolute top-2.5 z-[5] flex max-w-[calc(100%-20px)] flex-col items-start gap-1.5" style={{ left: left + 10 }}>
      <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-line bg-surface/95 p-1 shadow-card" role="toolbar" aria-label="Board tools">
        {TOOLS.map((t) => (
          <Btn key={t.tool} label={`${t.label} tool (${t.key})`} pressed={ed.tool === t.tool && !ed.placing} onClick={() => editor.set({ tool: t.tool, placing: null })}>
            {ICONS[t.tool]}
          </Btn>
        ))}
        <span className="mx-1 h-5 w-px bg-line" />
        <Btn label="Generate a grid in the selected zone (G)" disabled={!targetZone} onClick={() => targetZone && void openGenerator(targetZone)}>
          <Grid3x3 className="size-4" />
        </Btn>
        <Btn label={ed.snap ? 'Snapping on (hold Option to turn it off for a moment)' : 'Snapping off'} pressed={ed.snap} onClick={() => editor.set({ snap: !ed.snap })}>
          <Magnet className="size-4" />
        </Btn>
        <span className="mx-1 h-5 w-px bg-line" />
        <Btn label="Undo (Cmd+Z)" disabled={!canUndo} onClick={undo}>
          <Undo2 className="size-4" />
        </Btn>
        <Btn label="Redo (Shift+Cmd+Z)" disabled={!canRedo} onClick={redo}>
          <Redo2 className="size-4" />
        </Btn>
        {ed.tool === 'node' && (
          <Select aria-label="Type of new nodes" value={ed.nodeType ?? ''} onChange={(e) => editor.set({ nodeType: e.target.value || null })} className="h-8 rounded-lg py-0 text-[0.8125rem]" wrapperClassName="ml-1 w-40">
            <option value="">New nodes: no type</option>
            {nodeTypes.map((t) => (
              <option key={t.id} value={t.id}>
                New nodes: {t.name}
              </option>
            ))}
          </Select>
        )}
        {ed.tool === 'channel' && (
          <Select aria-label="Type of new channels" value={ed.channelType ?? ''} onChange={(e) => editor.set({ channelType: e.target.value || null })} className="h-8 rounded-lg py-0 text-[0.8125rem]" wrapperClassName="ml-1 w-44">
            <option value="">New channels: no type</option>
            {channelTypes.map((t) => (
              <option key={t.id} value={t.id}>
                New channels: {t.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <p className="max-w-md rounded-lg bg-surface/90 px-2.5 py-1 text-[0.75rem] text-muted" data-testid="tool-hint">
        {hint}
      </p>
    </div>
  );
}
