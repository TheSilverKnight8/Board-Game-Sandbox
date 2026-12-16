import { useRef } from 'react';
import { Download, Loader2, Package, Save, X } from 'lucide-react';
import { Button, Chip, IconButton } from '../components/ui';
import { AppMark } from '../graphics/AppMark';
import { CroswellMark } from '../graphics/Logo';
import { closeProject, pack, save } from '../lib/actions';
import { installUpdate } from '../lib/desktop/updater';
import { dockedOn, useLayout } from '../lib/layout';
import { isDesktop } from '../lib/platform';
import { panelView, useApp } from '../lib/store';
import { MainPanelProvider } from '../panels/context';
import { BoardCanvas } from './BoardCanvas';
import { DockedPanel, FloatingOverlay, Splitter } from './Docks';
import { PlayTopControls } from './PlayBar';

function TopBar() {
  const name = useApp((s) => s.project?.manifest.name ?? '');
  const dirty = useApp((s) => panelView(s).dirty);
  const busy = useApp((s) => s.busy);
  const update = useApp((s) => s.update);
  return (
    <header className="chrome z-30 flex h-12 shrink-0 items-center gap-2.5 border-b border-line bg-surface px-3">
      <AppMark size={26} />
      <h1 className="truncate text-lg" data-testid="project-name">
        {name}
      </h1>
      {dirty && (
        <Chip tone="accent" className="py-0.5" title="Cmd+S saves">
          Unsaved changes
        </Chip>
      )}
      <div className="flex-1" />
      {busy && (
        <span className="flex items-center gap-1.5 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" />
          {busy}
        </span>
      )}
      {update.kind === 'available' && (
        <Button size="xs" variant="navy" onClick={() => void installUpdate()} title="Installs the update and restarts the app">
          <Download className="size-3.5" />
          Update to {update.version}
        </Button>
      )}
      {update.kind === 'installing' && <span className="text-sm text-muted">Updating{update.percent != null ? ` ${update.percent}%` : ''}</span>}
      <PlayTopControls />
      <Button size="xs" variant={dirty ? 'primary' : 'secondary'} onClick={() => void save()} title="Save (Cmd+S)">
        <Save className="size-3.5" />
        Save
      </Button>
      <Button size="xs" onClick={() => void pack()} title="Pack the project into one file for sharing">
        <Package className="size-3.5" />
        Pack
      </Button>
      <IconButton label="Close the project" onClick={() => void closeProject()}>
        <X className="size-4" />
      </IconButton>
    </header>
  );
}

/**
 * The workspace (SPEC: Editors and tooling): the board canvas in the back as the main
 * window, with the editor windows docked around it: the project tree on the left, the
 * properties panel on the right, and along the bottom the console and log, the component
 * editor and the data table, as tabs.
 */
export function Workspace() {
  const container = useRef<HTMLDivElement>(null);
  const lay = useLayout((l) => l);
  const docked = { tree: !lay.floating.tree, properties: !lay.floating.properties };
  // The bottom dock holds the console, the component editor and the data table as tabs.
  const bottomTabs = dockedOn('bottom', lay);
  const bottomTab = bottomTabs.includes(lay.bottomTab) ? lay.bottomTab : bottomTabs[0];
  const left = docked.tree ? lay.left : 0;
  const right = docked.properties ? lay.right : 0;
  const bottom = bottomTab ? lay.bottom : 0;

  return (
    <MainPanelProvider>
      <div className="flex h-full flex-col">
        <TopBar />
        <div ref={container} className="relative min-h-0 flex-1 overflow-hidden">
          <BoardCanvas insets={{ left, right, bottom }} />
          {docked.tree && (
            <div className="absolute inset-y-0 left-0 z-10 border-r border-line" style={{ width: left }}>
              <DockedPanel id="tree" container={container} />
              <Splitter side="left" />
            </div>
          )}
          {docked.properties && (
            <div className="absolute inset-y-0 right-0 z-10 border-l border-line" style={{ width: right }}>
              <DockedPanel id="properties" container={container} />
              <Splitter side="right" />
            </div>
          )}
          {bottomTab && (
            <div className="absolute bottom-0 z-10 border-t border-line" style={{ left, right, height: bottom }}>
              <DockedPanel key={bottomTab} id={bottomTab} tabs={bottomTabs} container={container} />
              <Splitter side="bottom" />
            </div>
          )}
          {!isDesktop && (Object.entries(lay.floating) as [keyof typeof lay.floating, NonNullable<(typeof lay.floating)['tree']>][]).map(([id, rect]) => <FloatingOverlay key={id} id={id} rect={rect} />)}
        </div>
        <footer className="relative shrink-0 border-t border-line bg-bg py-1">
          <div className="stripes stripes-br stripes-sm" aria-hidden />
          <div className="absolute inset-y-0 left-0 flex w-[23%] items-center justify-center">
            <CroswellMark className="h-4 text-ink" />
          </div>
        </footer>
      </div>
    </MainPanelProvider>
  );
}
