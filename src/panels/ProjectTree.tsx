import { useState, type ReactNode } from 'react';
import { AlertTriangle, Box, ChevronRight, FileText, Folder, FolderOpen, Library, Plus, Spline, Square, LayoutTemplate } from 'lucide-react';
import type { Selection } from '../lib/store';
import { cx } from '../components/ui';
import { usePanel } from './context';

function same(a: Selection, b: Selection) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'folder' && b.kind === 'folder') return a.key === b.key;
  if (a.kind === 'file' && b.kind === 'file') return a.path === b.path;
  if (a.kind === 'board' && b.kind === 'board') return a.ids.length === 1 && b.ids.length === 1 && a.ids[0] === b.ids[0];
  if ((a.kind === 'type' && b.kind === 'type') || (a.kind === 'layout' && b.kind === 'layout')) return a.id === b.id;
  if (a.kind === 'library' && b.kind === 'library') return a.file === b.file;
  return a.kind === 'project';
}

function inBoardSelection(sel: Selection, id: string) {
  return sel?.kind === 'board' && sel.ids.includes(id);
}

function Row({ depth, selected, onClick, children, testId, title }: { depth: number; selected: boolean; onClick: () => void; children: ReactNode; testId?: string; title?: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-selected={selected}
      title={title}
      onClick={onClick}
      className={cx(
        'relative flex h-7 w-full min-w-0 items-center gap-1.5 pr-2 text-left text-[0.875rem] transition',
        selected ? 'bg-accent/12 text-ink before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent' : 'hover:bg-raised',
      )}
      style={{ paddingLeft: 8 + depth * 14 }}
    >
      {children}
    </button>
  );
}

function Group({ label, count, open, onToggle, action, testId, children }: { label: string; count?: number; open: boolean; onToggle: () => void; action?: ReactNode; testId?: string; children: ReactNode }) {
  return (
    <div>
      <div className="group flex h-7 items-center pr-1.5" style={{ paddingLeft: 8 + 14 }}>
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[0.875rem]" data-testid={testId} aria-expanded={open}>
          <ChevronRight className={cx('-ml-1 size-3.5 shrink-0 text-muted transition', open && 'rotate-90')} />
          <span className="truncate font-medium">{label}</span>
          {count !== undefined && <span className="ml-auto shrink-0 pr-1 text-[0.75rem] text-muted tabular-nums">{count}</span>}
        </button>
        {action}
      </div>
      {open && children}
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink">
      <Plus className="size-3.5" />
    </button>
  );
}

function Swatch({ color }: { color: string }) {
  return <span className="size-3 shrink-0 rounded-sm border border-line" style={{ background: color }} />;
}

/**
 * The project tree (SPEC: a project tree of zones, types, templates and rules): the
 * project; its zones, saved layouts and types; the folders later stages fill; and the
 * app's library, which every project can take from.
 */
export function ProjectTree() {
  const { view, dispatch } = usePanel();
  const [closed, setClosed] = useState<Set<string>>(new Set());
  if (!view.open) return <p className="p-3 text-sm text-muted">No project is open.</p>;
  const sel = view.selection;
  const select = (selection: Selection) => dispatch({ type: 'select', selection });
  const toggle = (key: string) =>
    setClosed((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const open = (key: string) => !closed.has(key);
  const b = view.board;
  const laterFolders = view.folders.filter((f) => f.key !== 'boards' && f.key !== 'types');

  return (
    <div className="chrome h-full overflow-y-auto py-1 scrollbar-thin" role="tree" aria-label="Project">
      <Row depth={0} selected={same(sel, { kind: 'project' })} onClick={() => select({ kind: 'project' })} testId="tree-project">
        <Box className="size-4 shrink-0 text-accent" />
        <span className="truncate font-medium">{view.name}</span>
        {view.dirty && <span className="ml-auto size-2 shrink-0 rounded-full bg-accent" title="Unsaved changes" />}
      </Row>

      {b && (
        <>
          <Group label="Zones" count={b.zones.length} open={open('zones')} onToggle={() => toggle('zones')} testId="tree-group-zones">
            {b.zones.length === 0 && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>None yet. Draw one with the Zone tool (Z).</p>}
            {b.zones.map((z) => (
              <Row
                key={z.id}
                depth={2}
                selected={inBoardSelection(sel, z.id)}
                onClick={() => {
                  select({ kind: 'board', ids: [z.id] });
                  dispatch({ type: 'show', ids: [z.id] });
                }}
                testId={`tree-zone-${z.id}`}
                title={z.id}
              >
                <Square className="size-3.5 shrink-0 text-muted" />
                <span className="truncate">{z.name || z.id}</span>
                <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums" title={`${z.cells} cells, ${z.nodes} nodes, ${z.channels} channels`}>
                  {z.cells}·{z.nodes}·{z.channels}
                </span>
              </Row>
            ))}
          </Group>

          <Group label="Saved layouts" count={b.layouts.length} open={open('layouts')} onToggle={() => toggle('layouts')} testId="tree-group-layouts">
            {b.layouts.length === 0 && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>Select cells and save them as a layout to reuse them.</p>}
            {b.layouts.map((l) => (
              <Row key={l.id} depth={2} selected={same(sel, { kind: 'layout', id: l.id })} onClick={() => select({ kind: 'layout', id: l.id })} testId={`tree-layout-${l.id}`} title={l.id}>
                <LayoutTemplate className="size-3.5 shrink-0 text-muted" />
                <span className="truncate">{l.name}</span>
              </Row>
            ))}
          </Group>

          <Group label="Node types" count={b.nodeTypes.length} open={open('nodeTypes')} onToggle={() => toggle('nodeTypes')} testId="tree-group-node-types" action={<AddButton label="Add a node type" onClick={() => dispatch({ type: 'edit', op: { op: 'add-type', kind: 'node' } })} />}>
            {b.nodeTypes.map((t) => (
              <Row key={t.id} depth={2} selected={same(sel, { kind: 'type', id: t.id })} onClick={() => select({ kind: 'type', id: t.id })} testId={`tree-type-${t.id}`} title={t.id}>
                <Swatch color={t.color} />
                <span className="truncate">{t.name}</span>
                <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">{t.uses}</span>
              </Row>
            ))}
          </Group>

          <Group
            label="Channel types"
            count={b.channelTypes.length}
            open={open('channelTypes')}
            onToggle={() => toggle('channelTypes')}
            testId="tree-group-channel-types"
            action={<AddButton label="Add a channel type" onClick={() => dispatch({ type: 'edit', op: { op: 'add-type', kind: 'channel' } })} />}
          >
            {b.channelTypes.map((t) => (
              <Row key={t.id} depth={2} selected={same(sel, { kind: 'type', id: t.id })} onClick={() => select({ kind: 'type', id: t.id })} testId={`tree-type-${t.id}`} title={t.id}>
                <Spline className="size-3.5 shrink-0" style={{ color: t.color }} />
                <span className="truncate">{t.name}</span>
                <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">{t.uses}</span>
              </Row>
            ))}
          </Group>

          {b.broken.length > 0 && (
            <Group label="Could not be read" count={b.broken.length} open={open('broken')} onToggle={() => toggle('broken')} testId="tree-group-broken">
              {b.broken.map((f) => (
                <Row key={f.path} depth={2} selected={same(sel, { kind: 'file', path: f.path })} onClick={() => select({ kind: 'file', path: f.path })} title={f.problem}>
                  <AlertTriangle className="size-3.5 shrink-0 text-accent" />
                  <span className="truncate">{f.path}</span>
                </Row>
              ))}
            </Group>
          )}
        </>
      )}

      {laterFolders.map((f) => {
        const isOpen = open(`folder-${f.key}`);
        return (
          <div key={f.key}>
            <Row depth={1} selected={same(sel, { kind: 'folder', key: f.key })} onClick={() => select({ kind: 'folder', key: f.key })} testId={`tree-folder-${f.key}`}>
              <span
                aria-hidden
                title={isOpen ? 'Hide its files' : 'Show its files'}
                className="-ml-1 flex size-5 shrink-0 items-center justify-center rounded text-muted hover:text-ink"
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(`folder-${f.key}`);
                }}
              >
                <ChevronRight className={cx('size-3.5 transition', isOpen && f.files.length > 0 && 'rotate-90', f.files.length === 0 && 'opacity-30')} />
              </span>
              {isOpen && f.files.length > 0 ? <FolderOpen className="size-4 shrink-0 text-muted" /> : <Folder className="size-4 shrink-0 text-muted" />}
              <span className="truncate">{f.label}</span>
              <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">{f.files.length > 0 ? f.files.length : `Stage ${f.stage}`}</span>
            </Row>
            {isOpen &&
              f.files.map((file) => (
                <Row key={file.path} depth={2} selected={same(sel, { kind: 'file', path: file.path })} onClick={() => select({ kind: 'file', path: file.path })}>
                  <FileText className="size-3.5 shrink-0 text-muted" />
                  <span className="truncate">{file.path.slice(f.folder.length + 1)}</span>
                </Row>
              ))}
          </div>
        );
      })}

      {view.others.length > 0 && (
        <>
          <p className="label-caps mt-3 px-3 pb-1 text-[0.6875rem] text-muted">Other files</p>
          {view.others.map((file) => (
            <Row key={file.path} depth={1} selected={same(sel, { kind: 'file', path: file.path })} onClick={() => select({ kind: 'file', path: file.path })}>
              <FileText className="size-3.5 shrink-0 text-muted" />
              <span className="truncate">{file.path}</span>
            </Row>
          ))}
        </>
      )}

      {b && (
        <>
          <p className="label-caps mt-3 flex items-center gap-1.5 px-3 pb-1 text-[0.6875rem] text-muted">
            <Library className="size-3.5" /> Library (every project)
          </p>
          <Group label="Saved layouts" count={b.library.layouts.length} open={open('libLayouts')} onToggle={() => toggle('libLayouts')} testId="tree-group-library-layouts">
            {b.library.layouts.length === 0 && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>Copy a saved layout here from its properties.</p>}
            {b.library.layouts.map((l) => (
              <Row key={l.file} depth={2} selected={same(sel, { kind: 'library', file: l.file })} onClick={() => select({ kind: 'library', file: l.file })} testId={`tree-library-${l.file}`}>
                <LayoutTemplate className="size-3.5 shrink-0 text-muted" />
                <span className="truncate">{l.name}</span>
              </Row>
            ))}
          </Group>
          <Group label="Path presets" count={b.library.channelTypes.length} open={open('libTypes')} onToggle={() => toggle('libTypes')} testId="tree-group-library-types">
            {b.library.channelTypes.length === 0 && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>Copy a channel type here from its properties.</p>}
            {b.library.channelTypes.map((t) => (
              <Row key={t.file} depth={2} selected={same(sel, { kind: 'library', file: t.file })} onClick={() => select({ kind: 'library', file: t.file })} testId={`tree-library-${t.file}`}>
                <Spline className="size-3.5 shrink-0" style={{ color: t.color }} />
                <span className="truncate">{t.name}</span>
              </Row>
            ))}
          </Group>
        </>
      )}
    </div>
  );
}
