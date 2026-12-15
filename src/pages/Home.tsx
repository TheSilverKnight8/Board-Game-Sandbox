import { useEffect, useState } from 'react';
import { AlertTriangle, Download, FolderOpen, Package, Plus } from 'lucide-react';
import { Button, Card } from '../components/ui';
import { APP_NAME } from '../config';
import { AppMark } from '../graphics/AppMark';
import { CroswellLogo } from '../graphics/Logo';
import { newProject, openFolder, openPacked } from '../lib/actions';
import { installUpdate } from '../lib/desktop/updater';
import { isDesktop } from '../lib/platform';
import { useApp } from '../lib/store';

function useVersion() {
  const [version, setVersion] = useState(__APP_VERSION__);
  useEffect(() => {
    if (!isDesktop) return;
    void import('@tauri-apps/api/app').then(({ getVersion }) => getVersion().then(setVersion));
  }, []);
  return version;
}

/** Home: shown when no project is open. The full Croswell Industries logo appears here only. */
export function Home() {
  const homeError = useApp((s) => s.homeError);
  const busy = useApp((s) => s.busy);
  const update = useApp((s) => s.update);
  const version = useVersion();

  return (
    <div className="chrome flex h-full flex-col overflow-y-auto">
      <div className="stripes stripes-tl mt-5 shrink-0" aria-hidden />
      <main className="mx-auto w-full max-w-4xl flex-1 px-8 pb-12 pt-10">
        <div className="max-w-3xl animate-rise">
          <div className="flex items-center gap-3">
            <AppMark size={40} />
            <p className="label-caps text-accent">Version {version}</p>
          </div>
          <h1 className="mt-4 text-5xl lg:text-6xl">{APP_NAME}</h1>
          <p className="mt-4 max-w-2xl text-lg text-muted">Design strategy board games end to end, then test, play and export them as digital games.</p>

          <div className="mt-9 flex flex-wrap gap-3">
            <Button variant="primary" size="lg" onClick={() => void newProject()} disabled={!!busy}>
              <Plus className="size-5" />
              New project
            </Button>
            <Button size="lg" onClick={() => void openFolder()} disabled={!!busy}>
              <FolderOpen className="size-5" />
              Open project folder
            </Button>
            <Button size="lg" onClick={() => void openPacked()} disabled={!!busy}>
              <Package className="size-5" />
              Open packed project
            </Button>
          </div>

          {homeError && (
            <p role="alert" className="mt-6 flex items-start gap-2 rounded-xl border border-warn/35 bg-warn/10 p-3 text-sm text-warn">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {homeError}
            </p>
          )}

          {(update.kind === 'available' || update.kind === 'installing') && (
            <Card className="mt-8 flex items-center gap-4 p-4">
              <Download className="size-5 shrink-0 text-accent" />
              <div className="flex-1 text-sm">
                {update.kind === 'available' ? (
                  <>
                    <strong className="text-ink">Version {update.version} is ready.</strong> Installing it restarts the app.
                  </>
                ) : (
                  <>Updating{update.percent != null ? ` (${update.percent}%)` : ''}</>
                )}
              </div>
              {update.kind === 'available' && (
                <Button size="sm" variant="navy" onClick={() => void installUpdate()}>
                  Install and restart
                </Button>
              )}
            </Card>
          )}
        </div>
      </main>
      <footer className="mb-5 shrink-0">
        <div className="relative">
          <div className="stripes stripes-br" aria-hidden />
          <div className="absolute inset-y-0 left-0 flex w-[23%] items-center justify-center">
            <CroswellLogo className="w-[85%] max-w-[15rem] text-ink" />
          </div>
        </div>
      </footer>
    </div>
  );
}
