import { useEffect } from 'react';
import { DialogHost } from './components/dialogs';
import { save } from './lib/actions';
import { loadLibrary, redo, undo } from './lib/boardActions';
import { historyKey } from './lib/keys';
import { useApp } from './lib/store';
import { Home } from './pages/Home';
import { Workspace } from './workspace/Workspace';

/** The main window: Home when no project is open, the workspace when one is. */
export default function App() {
  const open = useApp((s) => !!s.project);

  // The app-wide library of saved layouts and path presets (Caleb: in the project and app-wide).
  useEffect(() => {
    void loadLibrary();
  }, []);

  // Cmd+S (Ctrl+S elsewhere). The desktop app's menu has the same shortcut; `save`
  // ignores a second call for the same press.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
        return;
      }
      const history = historyKey(e);
      if (history && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        if (history === 'undo') undo();
        else redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      {open ? <Workspace /> : <Home />}
      <DialogHost />
    </>
  );
}
