import { useState, type ReactNode } from 'react';
import { AlertTriangle, Box, ChevronRight, Clock, FileCode2, FileText, ScrollText, Flag, Folder, FolderOpen, Image as ImageIcon, Library, Music, Plus, Spline, Square, LayoutTemplate, Type, Users } from 'lucide-react';
import { ACTORS_LABEL, findStage } from '../lib/time/model';
import type { Selection } from '../lib/store';
import { dropThing, editor, useEditor } from '../lib/editorState';
import type { Component, Template } from '../lib/things/model';
import { cx } from '../components/ui';
import { kindIcon, RESOURCE_ICON } from '../components/thingIcons';
import { usePanel } from './context';

/** Folders the tree shows as templates, tables and assets instead of as files. */
const THINGS_FOLDERS = new Set(['templates', 'tables', 'assets']);

function same(a: Selection, b: Selection) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'folder' && b.kind === 'folder') return a.key === b.key;
  if (a.kind === 'file' && b.kind === 'file') return a.path === b.path;
  if (a.kind === 'board' && b.kind === 'board') return a.ids.length === 1 && b.ids.length === 1 && a.ids[0] === b.ids[0];
  if ('id' in a && 'id' in b) return a.id === b.id;
  if (a.kind === 'players') return true;
  if (a.kind === 'library' && b.kind === 'library') return a.file === b.file;
  if (a.kind === 'rules' && b.kind === 'rules') return a.path === b.path;
  return a.kind === 'project';
}

function inBoardSelection(sel: Selection, id: string) {
  return sel?.kind === 'board' && sel.ids.includes(id);
}

function Row({
  depth,
  selected,
  onClick,
  children,
  testId,
  title,
  onPointerDown,
}: {
  depth: number;
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
  title?: string;
  onPointerDown?: (e: React.PointerEvent) => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-selected={selected}
      title={title}
      onClick={onClick}
      onPointerDown={onPointerDown}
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

/** A mark on what has rules written on it (Stage 5). */
function RulesMark({ id }: { id: string }) {
  const { view } = usePanel();
  if (!view.rules?.owners.includes(id)) return null;
  return <ScrollText className="size-3 shrink-0 text-muted" aria-label="Has rules" data-testid={`rules-mark-${id}`} />;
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
  const laterFolders = view.folders.filter((f) => f.key !== 'boards' && f.key !== 'types' && f.key !== 'rules' && !THINGS_FOLDERS.has(f.key));
  const things = view.things;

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
                <RulesMark id={t.id} />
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
                <RulesMark id={t.id} />
                <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">{t.uses}</span>
              </Row>
            ))}
          </Group>

          {things && <ThingGroups open={open} toggle={toggle} />}

          {view.time && <TimeGroups open={open} toggle={toggle} />}

          {view.rules && <RulesGroup open={open} toggle={toggle} />}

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
                <RulesMark id={t.id} />
              </Row>
            ))}
          </Group>
        </>
      )}
    </div>
  );
}

/**
 * The stages, nested as they run, and the game-end conditions (SPEC: Turn and phase
 * structure; Game end and victory). Their settings are in the properties panel.
 */
function TimeGroups({ open, toggle }: { open: (key: string) => boolean; toggle: (key: string) => void }) {
  const { view, dispatch } = usePanel();
  const time = view.time!;
  const sel = view.selection;
  const select = (selection: Selection) => dispatch({ type: 'select', selection });
  const kept = time.kept && <p className="py-1 text-[0.75rem] text-accent" style={{ paddingLeft: 8 + 28 }}>stages.json could not be read, so it is kept as it is.</p>;
  return (
    <>
      <Group
        label="Stages"
        count={time.list.length}
        open={open('stages')}
        onToggle={() => toggle('stages')}
        testId="tree-group-stages"
        action={!time.kept && <AddButton label="Add a stage" onClick={() => dispatch({ type: 'edit', op: { op: 'add-stage', parent: null } })} />}
      >
        {kept}
        {time.list.length === 0 && !time.kept && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>Rounds, phases, turns: how play goes around. Add one with +; stages go inside others.</p>}
        {time.list.map((s) => {
          const st = findStage(time.stages, s.id);
          return (
            <Row key={s.id} depth={2 + s.depth} selected={same(sel, { kind: 'stage', id: s.id })} onClick={() => select({ kind: 'stage', id: s.id })} testId={`tree-stage-${s.id}`} title={`${s.id}: ${st ? ACTORS_LABEL[st.actors] : ''}`}>
              <Clock className="size-3.5 shrink-0 text-muted" />
              <span className="truncate">{s.name}</span>
              <RulesMark id={s.id} />
              {st && (
                <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums" title={st.runs === null ? 'Runs until the game ends' : `Runs ${st.runs === 1 ? 'once' : `${st.runs} times`}`}>
                  {st.runs === null ? '∞' : `×${st.runs}`}
                </span>
              )}
            </Row>
          );
        })}
      </Group>

      <Group
        label="Game end"
        count={time.gameEnds.length}
        open={open('gameEnds')}
        onToggle={() => toggle('gameEnds')}
        testId="tree-group-game-end"
        action={!time.kept && <AddButton label="Add a game-end condition" onClick={() => dispatch({ type: 'edit', op: { op: 'add-game-end' } })} />}
      >
        {kept}
        {time.gameEnds.length === 0 && !time.kept && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>When the game is over, and who has won. Add a condition with +.</p>}
        {time.gameEnds.map((g) => (
          <Row key={g.id} depth={2} selected={same(sel, { kind: 'game_end', id: g.id })} onClick={() => select({ kind: 'game_end', id: g.id })} testId={`tree-game-end-${g.id}`} title={g.id}>
            <Flag className="size-3.5 shrink-0 text-muted" />
            <span className="truncate">{g.name}</span>
          </Row>
        ))}
      </Group>
    </>
  );
}

/**
 * The rules (SPEC: a project tree of zones, types, templates and rules): the game's own
 * files, then those written on stages, types, templates and components. A file opens in
 * the Rules tab.
 */
function RulesGroup({ open, toggle }: { open: (key: string) => boolean; toggle: (key: string) => void }) {
  const { view, dispatch } = usePanel();
  const rules = view.rules!;
  const sel = view.selection;
  const row = (f: (typeof rules.files)[number]) => (
    <Row key={f.path} depth={2} selected={same(sel, { kind: 'rules', path: f.path })} onClick={() => dispatch({ type: 'open-rules', path: f.path })} testId={`tree-rules-${f.path}`} title={f.path}>
      {f.owner ? <ScrollText className="size-3.5 shrink-0 text-muted" /> : <FileCode2 className="size-3.5 shrink-0 text-muted" />}
      <span className="truncate">{f.name}</span>
      {f.errors > 0 && (
        <span className="ml-auto shrink-0 rounded bg-danger px-1 text-[0.6875rem] font-medium text-white tabular-nums" title={`${f.errors} ${f.errors === 1 ? 'error' : 'errors'}`}>
          {f.errors}
        </span>
      )}
    </Row>
  );
  const own = rules.files.filter((f) => !f.owner);
  const written = rules.files.filter((f) => f.owner);
  return (
    <Group label="Rules" count={rules.files.length} open={open('rules')} onToggle={() => toggle('rules')} testId="tree-group-rules" action={<AddButton label="Add a rules file" onClick={() => dispatch({ type: 'new-rules' })} />}>
      {rules.files.length === 0 && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>What happens in play, written as rules. Add a file with +, or write rules on a stage, type or template from its properties.</p>}
      {own.map(row)}
      {written.length > 0 && own.length > 0 && <div className="mx-3 my-1 border-t border-line" />}
      {written.map(row)}
    </Group>
  );
}

const DRAG_START = 5;

/**
 * Templates with their components, kinds, resources, assets and players. A component can
 * be dragged from here onto a node on the board, to start the game there.
 */
function ThingGroups({ open, toggle }: { open: (key: string) => boolean; toggle: (key: string) => void }) {
  const { view, dispatch, main } = usePanel();
  const things = view.things!;
  const sel = view.selection;
  const select = (selection: Selection) => dispatch({ type: 'select', selection });
  const [choosingKind, setChoosingKind] = useState(false);
  const drag = useEditor((e) => e.thingDrag);

  const startDrag = (c: Component) => (e: React.PointerEvent) => {
    if (!main || e.button !== 0) return;
    const row = e.currentTarget as HTMLElement;
    const start = { x: e.clientX, y: e.clientY };
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_START) return;
      if (!dragging) row.setPointerCapture(ev.pointerId);
      dragging = true;
      editor.set({ thingDrag: { component: c.id, label: c.name || c.id, x: ev.clientX, y: ev.clientY } });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      editor.set({ thingDrag: null });
      if (!dragging || ev.type === 'pointercancel') return;
      // The click that ends a drag does not select the row.
      row.addEventListener('click', (ce) => ce.stopPropagation(), { capture: true, once: true });
      dropThing(c.id, ev.clientX, ev.clientY);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const templateRow = (t: Template) => {
    const Icon = kindIcon(t.kind);
    const key = `template-${t.id}`;
    // A template's components start hidden (a deck can have many): toggling its key shows them.
    const isOpen = !open(key);
    return (
      <div key={t.id}>
        <Row
          depth={2}
          selected={same(sel, { kind: 'thing', id: t.id })}
          onClick={() => {
            select({ kind: 'thing', id: t.id });
            dispatch({ type: 'designer', template: t.id });
          }}
          testId={`tree-template-${t.id}`}
          title={t.id}
        >
          <span
            aria-hidden
            title={isOpen ? 'Hide its components' : 'Show its components'}
            className="-ml-4 flex size-4 shrink-0 items-center justify-center rounded text-muted hover:text-ink"
            onClick={(e) => {
              e.stopPropagation();
              toggle(key);
            }}
          >
            <ChevronRight className={cx('size-3 transition', isOpen && t.components.length > 0 && 'rotate-90', t.components.length === 0 && 'opacity-30')} />
          </span>
          <Icon className="size-3.5 shrink-0 text-muted" />
          <span className="truncate">{t.name}</span>
          <RulesMark id={t.id} />
          <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums" title={`${t.components.length} components`}>
            {t.components.length}
          </span>
        </Row>
        {isOpen &&
          t.components.map((c) => (
            <Row
              key={c.id}
              depth={3}
              selected={same(sel, { kind: 'thing', id: c.id })}
              onClick={() => select({ kind: 'thing', id: c.id })}
              onPointerDown={startDrag(c)}
              testId={`tree-component-${c.id}`}
              title={main ? `${c.id}: drag onto a node to start the game there` : c.id}
            >
              <span className="truncate">{c.name || c.id}</span>
              <RulesMark id={c.id} />
              <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums" title={`${c.copies} in the game, ${things.placed[c.id]?.copies ?? 0} placed at the start`}>
                ×{c.copies}
              </span>
            </Row>
          ))}
      </div>
    );
  };

  return (
    <>
      <Group
        label="Templates"
        count={things.templates.length}
        open={open('templates')}
        onToggle={() => toggle('templates')}
        testId="tree-group-templates"
        action={<AddButton label="Add a template" onClick={() => setChoosingKind((v) => !v)} />}
      >
        {choosingKind && (
          <div className="mx-2 my-1 rounded-lg border border-line bg-surface py-1 shadow-card" role="menu" aria-label="Kind of the new template">
            {things.kinds.map((k) => {
              const Icon = kindIcon(k.id);
              return (
                <button
                  key={k.id}
                  type="button"
                  role="menuitem"
                  className="flex h-7 w-full items-center gap-1.5 px-2.5 text-left text-[0.8125rem] hover:bg-raised"
                  onClick={() => {
                    setChoosingKind(false);
                    dispatch({ type: 'edit', op: { op: 'add-template', kind: k.id } });
                  }}
                >
                  <Icon className="size-3.5 text-muted" /> {k.name}
                </button>
              );
            })}
          </div>
        )}
        {things.templates.length === 0 && !choosingKind && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>Cards, pieces, tokens, dice and tiles start as a template. Add one with +.</p>}
        {things.templates.map(templateRow)}
      </Group>

      <Group label="Kinds" count={things.kinds.length} open={open('kinds')} onToggle={() => toggle('kinds')} testId="tree-group-kinds" action={<AddButton label="Add a kind of your own" onClick={() => dispatch({ type: 'add-kind' })} />}>
        {things.kinds.map((k) => {
          const Icon = kindIcon(k.id);
          return (
            <Row key={k.id} depth={2} selected={same(sel, { kind: 'thing', id: k.id })} onClick={() => select({ kind: 'thing', id: k.id })} testId={`tree-kind-${k.id}`} title={k.builtin ? `${k.id} (built in)` : k.id}>
              <Icon className="size-3.5 shrink-0 text-muted" />
              <span className="truncate">{k.name}</span>
              <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">{k.templates}</span>
            </Row>
          );
        })}
      </Group>

      <Group label="Resources" count={things.resources.length} open={open('resources')} onToggle={() => toggle('resources')} testId="tree-group-resources" action={<AddButton label="Add a resource" onClick={() => dispatch({ type: 'edit', op: { op: 'add-resource' } })} />}>
        {things.resources.length === 0 && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>Counted things, like money or points. Nodes can start with some.</p>}
        {things.resources.map((r) => {
          const Icon = r.icon ? RESOURCE_ICON[r.icon] : undefined;
          return (
            <Row key={r.id} depth={2} selected={same(sel, { kind: 'thing', id: r.id })} onClick={() => select({ kind: 'thing', id: r.id })} testId={`tree-resource-${r.id}`} title={r.id}>
              {Icon ? <Icon className="size-3.5 shrink-0" style={{ color: r.color }} /> : <Swatch color={r.color} />}
              <span className="truncate">{r.name}</span>
              <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">{r.uses}</span>
            </Row>
          );
        })}
      </Group>

      <Group label="Assets" count={things.assets.length} open={open('assets')} onToggle={() => toggle('assets')} testId="tree-group-assets" action={<AddButton label="Import assets" onClick={() => dispatch({ type: 'import-assets' })} />}>
        {things.assets.length === 0 && <p className="py-1 text-[0.75rem] text-muted" style={{ paddingLeft: 8 + 28 }}>Images, fonts and sounds. Import them with +.</p>}
        {things.assets.map((a) => {
          const Icon = a.type === 'image' ? ImageIcon : a.type === 'font' ? Type : Music;
          return (
            <Row key={a.id} depth={2} selected={same(sel, { kind: 'thing', id: a.id })} onClick={() => select({ kind: 'thing', id: a.id })} testId={`tree-asset-${a.id}`} title={a.id}>
              <Icon className="size-3.5 shrink-0 text-muted" />
              <span className="truncate">{a.file.replace(/^assets\//, '')}</span>
              <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">{a.uses}</span>
            </Row>
          );
        })}
      </Group>

      <Row depth={1} selected={same(sel, { kind: 'players' })} onClick={() => select({ kind: 'players' })} testId="tree-players">
        <Users className="size-4 shrink-0 text-muted" />
        <span className="truncate font-medium">Players</span>
        <span className="ml-auto shrink-0 text-[0.75rem] text-muted tabular-nums">
          {things.players.min === things.players.max ? things.players.min : `${things.players.min}–${things.players.max}`}
        </span>
      </Row>

      {drag && (
        <div className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-lg border border-accent bg-surface px-2 py-1 text-[0.8125rem] shadow-pop" style={{ left: drag.x + 12, top: drag.y + 10 }}>
          {drag.label}
        </div>
      )}
    </>
  );
}
