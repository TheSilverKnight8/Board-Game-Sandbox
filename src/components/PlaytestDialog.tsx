import { useState } from 'react';
import { Shuffle } from 'lucide-react';
import { newSeed } from '../lib/engine/random';
import type { Players } from '../lib/things/model';
import { DialogFrame } from './dialogs';
import { Button, Input, Segmented } from './ui';

export interface PlaytestAnswer {
  seats: number;
  seed: string;
}

/**
 * Starting a playtest (Caleb: choose the seats and the seed). The same seed and the same
 * moves give the same game.
 */
export function PlaytestDialog({ players, close }: { players: Players; close: (v: PlaytestAnswer | null) => void }) {
  const [seats, setSeats] = useState(players.min);
  const [seed, setSeed] = useState(newSeed);
  const counts = Array.from({ length: players.max - players.min + 1 }, (_, i) => players.min + i);
  return (
    <DialogFrame title="Playtest">
      <form
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (seed.trim()) close({ seats, seed: seed.trim() });
        }}
      >
        <div>
          <span className="label-caps text-muted">Seats</span>
          <div className="mt-1.5">
            <Segmented<string> value={String(seats)} onChange={(v) => setSeats(Number(v))} options={counts.map((n) => ({ value: String(n), label: String(n), title: `${n} seats` }))} />
          </div>
          <p className="mt-1.5 text-sm text-muted">{players.seats.slice(0, seats).map((s) => s.name).join(', ')}</p>
        </div>
        <div>
          <label className="label-caps text-muted" htmlFor="playtest-seed">
            Seed
          </label>
          <div className="mt-1.5 flex gap-2">
            <Input id="playtest-seed" value={seed} onChange={(e) => setSeed(e.target.value)} className="font-mono" spellCheck={false} autoFocus onFocus={(e) => e.target.select()} />
            <Button onClick={() => setSeed(newSeed())} title="A new seed">
              <Shuffle className="size-4" />
              New
            </Button>
          </div>
          <p className="mt-1.5 text-sm text-muted">Shuffles, draws and rolls follow from the seed: the same seed and the same moves give the same game.</p>
        </div>
        <p className="text-sm text-muted">Nothing in a playtest is saved, and the design cannot be changed until it stops.</p>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => close(null)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!seed.trim()}>
            Start
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}
