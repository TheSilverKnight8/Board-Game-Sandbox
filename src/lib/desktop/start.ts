import { startMainWindow } from './mainWindow';
import { startMenu } from './menu';
import { startPanelHost } from './panelWindows';
import { checkForUpdates } from './updater';

export function startDesktop() {
  startMainWindow();
  startPanelHost();
  void startMenu();
  void checkForUpdates();
}
