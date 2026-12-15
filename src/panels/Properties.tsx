import { useEffect, useState, type ReactNode } from 'react';
import { formatBytes } from '../lib/actions';
import { Input } from '../components/ui';
import { usePanel } from './context';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="label-caps text-[0.6875rem] text-muted">{label}</div>
      <div className="mt-1 text-[0.875rem]">{children}</div>
    </div>
  );
}

function Path({ children }: { children: string }) {
  return <span className="select-text break-all font-mono text-[0.75rem] text-ink">{children}</span>;
}

/** The project's name: a change is kept on Return or when the field loses focus; Escape puts it back. */
function NameField({ name, onCommit }: { name: string; onCommit: (name: string) => void }) {
  const [value, setValue] = useState(name);
  useEffect(() => {
    setValue(name);
  }, [name]);
  return (
    <Input
      aria-label="Game name"
      value={value}
      className="h-9 rounded-lg"
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => (value.trim() ? onCommit(value) : setValue(name))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setValue(name);
          e.stopPropagation();
        }
      }}
    />
  );
}

/** The properties panel (SPEC: Editors and tooling): the selection's properties. */
export function Properties() {
  const { view, dispatch } = usePanel();
  if (!view.open) return <p className="p-3 text-sm text-muted">No project is open.</p>;
  const sel = view.selection;
  let body: ReactNode;

  if (!sel) body = <p className="text-sm text-muted">Select something in the project tree to see its properties here.</p>;
  else if (sel.kind === 'project')
    body = (
      <>
        <h3 className="text-lg">Project</h3>
        <Field label="Game name">
          <NameField name={view.name} onCommit={(name) => dispatch({ type: 'rename-project', name })} />
        </Field>
        <Field label="Folder">
          <Path>{view.root}</Path>
        </Field>
        <Field label="Format">Version {view.version}</Field>
        <Field label="State">{view.dirty ? <span className="text-accent">Unsaved changes (Cmd+S saves)</span> : 'Saved'}</Field>
      </>
    );
  else if (sel.kind === 'folder') {
    const f = view.folders.find((x) => x.key === sel.key)!;
    body = (
      <>
        <h3 className="text-lg">{f.label}</h3>
        <Field label="Holds">{f.holds}</Field>
        <Field label="Folder">
          <Path>{`${view.root}/${f.folder}`}</Path>
        </Field>
        <Field label="Files">{f.files.length === 0 ? `None yet. Stage ${f.stage} starts filling it.` : f.files.length}</Field>
      </>
    );
  } else {
    const file = [...view.folders.flatMap((f) => f.files), ...view.others].find((x) => x.path === sel.path);
    body = file ? (
      <>
        <h3 className="break-all text-lg">{file.path.split('/').pop()}</h3>
        <Field label="Path">
          <Path>{`${view.root}/${file.path}`}</Path>
        </Field>
        <Field label="Size">{formatBytes(file.size)}</Field>
      </>
    ) : (
      <p className="text-sm text-muted">That file is no longer in the project.</p>
    );
  }

  return <div className="h-full space-y-4 overflow-y-auto p-3 scrollbar-thin">{body}</div>;
}
