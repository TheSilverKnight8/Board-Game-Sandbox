import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { platform, joinPath } from '../lib/platform';
import { safeFolderName } from '../lib/project/format';
import { DialogFrame } from './dialogs';
import { Button, Input } from './ui';

/** New project: the game's name and where its folder goes. */
export function NewProjectDialog({ location: initial, close }: { location: string; close: (v: { name: string; location: string } | null) => void }) {
  const [name, setName] = useState('Untitled game');
  const [location, setLocation] = useState(initial);
  const folder = joinPath(location, safeFolderName(name));
  return (
    <DialogFrame title="New project" className="max-w-lg">
      <form
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) close({ name: name.trim(), location });
        }}
      >
        <div>
          <label className="label-caps text-muted" htmlFor="new-name">
            Game name
          </label>
          <Input id="new-name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5" autoFocus onFocus={(e) => e.target.select()} />
        </div>
        <div>
          <span className="label-caps text-muted">Location</span>
          <div className="mt-1.5 flex gap-2">
            <div className="flex h-11 min-w-0 flex-1 items-center truncate rounded-xl border border-line bg-raised px-3.5 text-[0.9375rem]" title={location} data-testid="new-location">
              {location}
            </div>
            <Button
              onClick={async () => {
                const picked = await platform.pickFolder('Choose where the project folder goes', location);
                if (picked) setLocation(picked);
              }}
            >
              <FolderOpen className="size-4" />
              Choose
            </Button>
          </div>
        </div>
        <p className="text-sm text-muted">
          Makes the folder <span className="break-all font-mono text-[0.8125rem] text-ink">{folder}</span> with the project's manifest and its folders.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => close(null)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!name.trim()}>
            Create
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}
