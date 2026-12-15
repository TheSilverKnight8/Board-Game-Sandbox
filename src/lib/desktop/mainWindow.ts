import { getCurrentWindow } from '@tauri-apps/api/window';
import { exit } from '@tauri-apps/plugin-process';
import { APP_NAME } from '../../config';
import { settleUnsaved } from '../actions';
import { isDirty } from '../project/project';
import { app } from '../store';
import { hidePanelWindows } from './panelWindows';

/**
 * The main window: its title shows the project and unsaved changes, and closing it or
 * quitting asks about unsaved changes first. (A quit from the Dock or at logout cannot be
 * stopped by the app, so it does not ask.)
 */

export async function quit() {
  if (!(await settleUnsaved('Quitting'))) return;
  await hidePanelWindows();
  await exit(0);
}

export function startMainWindow() {
  const win = getCurrentWindow();
  let lastTitle = '';
  const update = () => {
    const p = app.get().project;
    const title = p ? `${isDirty(p) ? '● ' : ''}${p.manifest.name} — ${APP_NAME}` : APP_NAME;
    if (title !== lastTitle) {
      lastTitle = title;
      void win.setTitle(title);
    }
  };
  app.subscribe(update);
  update();

  void win.onCloseRequested(async (event) => {
    event.preventDefault();
    if (!(await settleUnsaved('Closing the window'))) return;
    await hidePanelWindows();
    await win.destroy();
  });
}
