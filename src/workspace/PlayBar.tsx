import { Eye, Flag, Hand, MessageCircleQuestion, Play, RotateCcw, SkipForward, Sparkles, Square, Undo2 } from 'lucide-react';
import { Button, Select, cx } from '../components/ui';
import { dispatchPlay } from '../lib/play/session';
import type { PlayView } from '../lib/play/view';
import { panelView, useApp } from '../lib/store';

/** The playtest as the main window shows it. */
export function usePlay(): PlayView | null {
  return useApp((s) => (s.play ? panelView(s).play : null));
}

function seatDot(color: string) {
  return <span className="inline-block size-2.5 shrink-0 rounded-full border border-line align-middle" style={{ background: color }} />;
}

/**
 * Over the board in a playtest: where the game is, and what the seat acting can do
 * besides changes (Caleb: the player ends each action; Pass; End turn).
 */
export function PlayBar({ left, right }: { left: number; right: number }) {
  const v = usePlay();
  if (!v) return null;
  const c = v.controls;
  const actorColor = v.actor?.seat ? v.seats[v.actor.seat - 1]?.color : null;
  return (
    <div className="pointer-events-none absolute top-3 flex flex-col items-center gap-2 px-3" style={{ left, right }}>
      <div className="chrome pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-line bg-surface/95 px-3 py-2 shadow-card" data-testid="play-bar">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[0.875rem] font-medium" data-testid="play-status">
            {v.over ? <Flag className="size-4 shrink-0 text-accent" /> : actorColor && seatDot(actorColor)}
            <span className="truncate">{v.status}</span>
          </div>
          {v.stages.length > 1 && !v.over && <div className="truncate text-[0.75rem] text-muted">{v.stages.join(' › ')}</div>}
        </div>
        {v.actor?.role === 'anyone' && v.viewer === 'all' && (
          <Select aria-label="Act as" value={String(v.actAs)} onChange={(e) => dispatchPlay({ do: 'act-as', seat: Number(e.target.value) })} className="h-8 rounded-lg py-0 text-[0.8125rem]">
            {v.seats.map((s) => (
              <option key={s.seat} value={s.seat}>
                Act as {s.name}
              </option>
            ))}
          </Select>
        )}
        {v.actions.map((a) => (
          <Button key={a.name} size="xs" onClick={() => dispatchPlay({ do: 'action', name: a.name, self: null })} data-testid={`play-bar-action-${a.name}`}>
            <Sparkles className="size-3.5" /> {a.label}
          </Button>
        ))}
        {c.takeBack && (
          <Button size="xs" variant="ghost" onClick={() => dispatchPlay({ do: 'take-back' })} title={v.ask ? 'Takes back what led to the question (Cmd+Z)' : 'Takes back the last change (Cmd+Z)'}>
            <Undo2 className="size-3.5" /> Take back
          </Button>
        )}
        {c.endAction && (
          <Button size="xs" variant="primary" onClick={() => dispatchPlay({ do: 'end-action' })}>
            <Play className="size-3.5" /> End action
          </Button>
        )}
        {c.pass && (
          <Button size="xs" onClick={() => dispatchPlay({ do: 'pass' })} title={v.actor?.role === 'response' ? 'No response to the action' : 'Out of this stage until it runs again'}>
            <Hand className="size-3.5" /> Pass
          </Button>
        )}
        {c.endTurn && (
          <Button size="xs" variant="navy" onClick={() => dispatchPlay({ do: 'end-turn' })} title={c.endAction ? 'Ends the action under way, then the turn' : undefined}>
            <SkipForward className="size-3.5" /> End turn
          </Button>
        )}
      </div>
      {v.ask && (
        <div className="chrome pointer-events-auto flex max-w-full items-center gap-2 rounded-lg border border-accent/50 bg-surface/95 px-3 py-1.5 text-[0.8125rem] shadow-card" data-testid="play-ask-bar">
          <MessageCircleQuestion className="size-3.5 shrink-0 text-accent" />
          <span className="truncate">
            {v.ask.canAnswer ? `Choose ${v.ask.count === 1 ? 'one' : v.ask.count} on the board or in the properties panel.` : `Waiting for ${v.ask.seatName} to answer.`}
          </span>
        </div>
      )}
      {v.draft && (
        <div className="chrome pointer-events-auto max-w-full rounded-lg border border-line bg-surface/95 px-3 py-1.5 text-[0.8125rem] shadow-card" data-testid="play-draft">
          <span className="font-medium">{v.draft.seat}’s action under way:</span> {v.draft.lines.join(' ')}
        </div>
      )}
      {v.steppedBack && (
        <div className="chrome pointer-events-auto flex items-center gap-2 rounded-lg border border-accent/40 bg-surface/95 px-3 py-1.5 text-[0.8125rem] shadow-card" data-testid="play-stepped-back">
          <RotateCcw className="size-3.5 text-accent" />
          Looking back at step {v.cursor + 1} of {v.log.length}. Acting here drops the later steps.
          <Button size="xs" variant="ghost" onClick={() => dispatchPlay({ do: 'step', cursor: v.log.length - 1 })}>
            Back to the latest
          </Button>
        </div>
      )}
    </div>
  );
}

/** The pass-the-device screen (Caleb): play has moved on to another seat, whose view is covered until the device is passed. */
export function PlayCover() {
  const v = usePlay();
  if (!v || v.cover === null) return null;
  const to = v.seats[v.cover - 1];
  const from = typeof v.viewer === 'number' ? v.seats[v.viewer - 1] : null;
  return (
    <div className="chrome absolute inset-0 z-20 flex items-center justify-center bg-navy/85 p-6" data-testid="play-cover">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 text-center shadow-pop">
        <div className="mx-auto mb-3 size-4 rounded-full border border-line" style={{ background: to?.color }} />
        <h2 className="text-2xl">Pass the device to {to?.name}</h2>
        <p className="mt-2 text-sm text-muted">{v.coverWhy === 'ask' ? `The rules ask ${to?.name} something.` : `It is ${to?.name}’s turn.`} The board stays hidden until they have the device.</p>
        <div className="mt-5 flex flex-col gap-2">
          <Button variant="primary" onClick={() => dispatchPlay({ do: 'cover', take: true })}>
            <Eye className="size-4" /> Show {to?.name}’s view
          </Button>
          {from && (
            <Button variant="ghost" onClick={() => dispatchPlay({ do: 'cover', take: false })}>
              Keep watching as {from.name}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The top bar's playtest controls: start it; while it runs, whose view the board shows, free move, and Stop. */
export function PlayTopControls() {
  const v = usePlay();
  const open = useApp((s) => !!s.board);
  if (!open) return null;
  if (!v)
    return (
      <Button size="xs" variant="navy" onClick={() => dispatchPlay({ do: 'start' })} title="Play the game by hand, with every change in the log">
        <Play className="size-3.5" />
        Playtest
      </Button>
    );
  return (
    <div className="flex items-center gap-2" data-testid="play-controls">
      <span className="label-caps rounded-md bg-accent px-1.5 py-0.5 text-[0.6875rem] text-white">Playtest</span>
      <Select aria-label="View" value={String(v.viewer)} onChange={(e) => dispatchPlay({ do: 'viewer', viewer: e.target.value === 'all' ? 'all' : Number(e.target.value) })} className="h-8 rounded-lg py-0 text-[0.8125rem]">
        <option value="all">View: everything</option>
        {v.seats.map((s) => (
          <option key={s.seat} value={s.seat}>
            View: {s.name}
          </option>
        ))}
      </Select>
      <label className={cx('flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[0.8125rem]', v.free ? 'border-accent bg-accent/10' : 'border-line')} title="Moves anywhere, past channels, types and limits, and ends any turn">
        <input type="checkbox" className="size-3.5 accent-[var(--accent)]" checked={v.free} onChange={(e) => dispatchPlay({ do: 'free', on: e.target.checked })} />
        Free move
      </label>
      <Button size="xs" onClick={() => dispatchPlay({ do: 'stop' })} title="Ends the playtest; nothing in it is saved">
        <Square className="size-3.5" />
        Stop
      </Button>
    </div>
  );
}
