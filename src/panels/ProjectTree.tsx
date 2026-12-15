import { useState } from 'react';
import { Box, ChevronRight, FileText, Folder, FolderOpen } from 'lucide-react';
import type { Selection } from '../lib/store';
import { cx } from '../components/ui';
import { usePanel } from './context';

function same(a: Selection, b: Selection) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'folder' && b.kind === 'folder') return a.key === b.key;
  if (a.kind === 'file' && b.kind === 'file') return a.path === b.path;
  return true;
}

function Row({ depth, selected, onClick, children, testId }: { depth: number; selected: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-selected={selected}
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

/**
 * The project tree (SPEC: Editors and tooling): the project, then its folders and what
 * is in them. Stage 1 has the folders; later stages put boards, types, templates,
 * rules, tables and assets in them.
 */
export function ProjectTree() {
  const { view, dispatch } = usePanel();
  const [closed, setClosed] = useState<Set<string>>(new Set());
  if (!view.open) return <p className="p-3 text-sm text-muted">No project is open.</p>;
  const select = (selection: Selection) => dispatch({ type: 'select', selection });
  const toggle = (key: string) =>
    setClosed((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="chrome h-full overflow-y-auto py-1 scrollbar-thin" role="tree" aria-label="Project">
      <Row depth={0} selected={same(view.selection, { kind: 'project' })} onClick={() => select({ kind: 'project' })} testId="tree-project">
        <Box className="size-4 shrink-0 text-accent" />
        <span className="truncate font-medium">{view.name}</span>
        {view.dirty && <span className="ml-auto size-2 shrink-0 rounded-full bg-accent" title="Unsaved changes" />}
      </Row>
      {view.folders.map((f) => {
        const open = !closed.has(f.key);
        return (
          <div key={f.key}>
            <Row depth={1} selected={same(view.selection, { kind: 'folder', key: f.key })} onClick={() => select({ kind: 'folder', key: f.key })} testId={`tree-folder-${f.key}`}>
              <span
                aria-hidden
                title={open ? 'Hide its files' : 'Show its files'}
                className="-ml-1 flex size-5 shrink-0 items-center justify-center rounded text-muted hover:text-ink"
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(f.key);
                }}
              >
                <ChevronRight className={cx('size-3.5 transition', open && f.files.length > 0 && 'rotate-90', f.files.length === 0 && 'opacity-30')} />
              </span>
              {open && f.files.length > 0 ? <FolderOpen className="size-4 shrink-0 text-muted" /> : <Folder className="size-4 shrink-0 text-muted" />}
              <span className="truncate">{f.label}</span>
              <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">{f.files.length > 0 ? f.files.length : `Stage ${f.stage}`}</span>
            </Row>
            {open &&
              f.files.map((file) => (
                <Row key={file.path} depth={2} selected={same(view.selection, { kind: 'file', path: file.path })} onClick={() => select({ kind: 'file', path: file.path })}>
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
            <Row key={file.path} depth={1} selected={same(view.selection, { kind: 'file', path: file.path })} onClick={() => select({ kind: 'file', path: file.path })}>
              <FileText className="size-3.5 shrink-0 text-muted" />
              <span className="truncate">{file.path}</span>
            </Row>
          ))}
        </>
      )}
    </div>
  );
}
