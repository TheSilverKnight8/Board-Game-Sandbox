import { getVersion } from '@tauri-apps/api/app';
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from '@tauri-apps/api/menu';
import { APP_NAME, SOURCE_URL } from '../../config';
import { closeProject, newProject, openFolder, openPacked, pack, save } from '../actions';
import { resetLayout } from '../layout';
import { app } from '../store';
import { quit } from './mainWindow';
import { checkForUpdates } from './updater';

/** The Mac menu bar. Its shortcuts work whichever of the app's windows is in front. */
export async function startMenu() {
  const sep = () => PredefinedMenuItem.new({ item: 'Separator' });
  const version = await getVersion();

  const appMenu = await Submenu.new({
    text: APP_NAME,
    items: [
      await PredefinedMenuItem.new({ item: { About: { name: APP_NAME, version, copyright: 'Croswell Industries', website: SOURCE_URL, websiteLabel: 'Source on GitHub' } } }),
      await MenuItem.new({ id: 'check-updates', text: 'Check for Updates…', action: () => void checkForUpdates(true) }),
      await sep(),
      await PredefinedMenuItem.new({ item: 'Services' }),
      await sep(),
      await PredefinedMenuItem.new({ item: 'Hide' }),
      await PredefinedMenuItem.new({ item: 'HideOthers' }),
      await PredefinedMenuItem.new({ item: 'ShowAll' }),
      await sep(),
      // The app's own Quit, so unsaved changes are asked about first.
      await MenuItem.new({ id: 'quit', text: `Quit ${APP_NAME}`, accelerator: 'CmdOrCtrl+Q', action: () => void quit() }),
    ],
  });

  const saveItem = await MenuItem.new({ id: 'save', text: 'Save', accelerator: 'CmdOrCtrl+S', action: () => void save() });
  const packItem = await MenuItem.new({ id: 'pack', text: 'Pack Project…', action: () => void pack() });
  const closeItem = await MenuItem.new({ id: 'close-project', text: 'Close Project', action: () => void closeProject() });
  const fileMenu = await Submenu.new({
    text: 'File',
    items: [
      await MenuItem.new({ id: 'new', text: 'New Project…', accelerator: 'CmdOrCtrl+N', action: () => void newProject() }),
      await MenuItem.new({ id: 'open-folder', text: 'Open Project Folder…', accelerator: 'CmdOrCtrl+O', action: () => void openFolder() }),
      await MenuItem.new({ id: 'open-packed', text: 'Open Packed Project…', accelerator: 'CmdOrCtrl+Shift+O', action: () => void openPacked() }),
      await sep(),
      saveItem,
      packItem,
      await sep(),
      closeItem,
    ],
  });

  // Text fields need these for copy, paste and undo to work on the Mac.
  const editMenu = await Submenu.new({
    text: 'Edit',
    items: await Promise.all([
      PredefinedMenuItem.new({ item: 'Undo' }),
      PredefinedMenuItem.new({ item: 'Redo' }),
      sep(),
      PredefinedMenuItem.new({ item: 'Cut' }),
      PredefinedMenuItem.new({ item: 'Copy' }),
      PredefinedMenuItem.new({ item: 'Paste' }),
      PredefinedMenuItem.new({ item: 'SelectAll' }),
    ]),
  });

  const windowMenu = await Submenu.new({
    text: 'Window',
    items: [
      await PredefinedMenuItem.new({ item: 'Minimize' }),
      await PredefinedMenuItem.new({ item: 'Zoom' }),
      await PredefinedMenuItem.new({ item: 'Fullscreen' }),
      await sep(),
      await MenuItem.new({ id: 'reset-layout', text: 'Dock All Panels', action: () => resetLayout() }),
      await sep(),
      await PredefinedMenuItem.new({ item: 'CloseWindow' }),
    ],
  });

  const menu = await Menu.new({ items: [appMenu, fileMenu, editMenu, windowMenu] });
  await menu.setAsAppMenu();
  await windowMenu.setAsWindowsMenuForNSApp().catch(() => undefined);

  let wasOpen: boolean | null = null;
  const sync = () => {
    const open = !!app.get().project;
    if (open === wasOpen) return;
    wasOpen = open;
    void saveItem.setEnabled(open);
    void packItem.setEnabled(open);
    void closeItem.setEnabled(open);
  };
  app.subscribe(sync);
  sync();
}
