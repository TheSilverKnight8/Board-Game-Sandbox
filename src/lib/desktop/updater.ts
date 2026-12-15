import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { settleUnsaved } from '../actions';
import { app, errorText, log } from '../store';

/**
 * Updates (Caleb: installers with updates). Each release on GitHub carries a signed
 * update; the app looks for one when it opens and when asked from the app menu, and
 * installs it only when told to.
 */

let pending: Update | null = null;

export async function checkForUpdates(fromMenu = false) {
  if (import.meta.env.DEV) {
    if (fromMenu) log('info', 'Updates are not checked in a development build.');
    return;
  }
  app.set({ update: { kind: 'checking' } });
  try {
    const update = await check();
    pending = update;
    if (update) {
      app.set({ update: { kind: 'available', version: update.version } });
      log('info', `Version ${update.version} is available.`);
    } else {
      app.set({ update: { kind: 'latest' } });
      if (fromMenu) log('ok', 'This is the latest version.');
    }
  } catch (e) {
    app.set({ update: { kind: 'error', message: errorText(e) } });
    if (fromMenu || app.get().project) log('warn', `Could not check for updates: ${errorText(e)}`);
  }
}

export async function installUpdate() {
  if (!pending) return;
  if (!(await settleUnsaved('Updating'))) return;
  let total = 0;
  let got = 0;
  app.set({ update: { kind: 'installing', percent: null } });
  try {
    await pending.downloadAndInstall((event) => {
      if (event.event === 'Started') total = event.data.contentLength ?? 0;
      else if (event.event === 'Progress') {
        got += event.data.chunkLength;
        app.set({ update: { kind: 'installing', percent: total ? Math.min(100, Math.round((got / total) * 100)) : null } });
      }
    });
    await relaunch();
  } catch (e) {
    app.set({ update: { kind: 'error', message: errorText(e) } });
    log('error', `Could not install the update: ${errorText(e)}`);
  }
}
