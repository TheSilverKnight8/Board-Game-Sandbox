import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eraser } from 'lucide-react';
import { IconButton, Segmented, cx } from '../components/ui';
import type { PlayView } from '../lib/play/view';
import { usePanel } from './context';

const toneClass = { info: 'text-ink', ok: 'text-navy', warn: 'text-warn', error: 'text-danger' } as const;
const toneMark = { info: '·', ok: '✓', warn: '!', error: '✕' } as const;

function time(t: number) {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

/**
 * The console and log (SPEC: Editors and tooling). The console has the editor's
 * messages: what was opened, saved and packed, and anything that went wrong. The log is
 * the history log of the playtest running (SPEC: every change is recorded as a log entry).
 */
export function ConsolePanel() {
  const { view, dispatch } = usePanel();
  const [tab, setTab] = useState<'console' | 'log'>('console');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab === 'console') end.current?.scrollIntoView({ block: 'end' });
  }, [view.console.length, tab]);
  // A playtest that starts shows its log.
  const playId = view.play?.id ?? null;
  useEffect(() => {
    if (playId !== null) setTab('log');
  }, [playId]);

  return (
    <div className="flex h-full flex-col">
      <div className="chrome flex h-9 shrink-0 items-center gap-2 border-b border-line px-2">
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'console', label: 'Console' },
            { value: 'log', label: 'Log' },
          ]}
        />
        <div className="flex-1" />
        {tab === 'log' && view.play && (
          <div className="flex items-center gap-1">
            <IconButton label="Step back (Cmd+Z)" onClick={() => dispatch({ type: 'play', action: { do: 'back' } })} className="size-7">
              <ChevronLeft className="size-4" />
            </IconButton>
            <span className="text-[0.75rem] text-muted tabular-nums" data-testid="log-position">
              Step {view.play.cursor + 1} of {view.play.log.length}
            </span>
            <IconButton label="Step forward (Shift+Cmd+Z)" onClick={() => dispatch({ type: 'play', action: { do: 'forward' } })} className="size-7">
              <ChevronRight className="size-4" />
            </IconButton>
          </div>
        )}
        {tab === 'console' && (
          <IconButton label="Clear the console" onClick={() => dispatch({ type: 'clear-console' })} className="size-7">
            <Eraser className="size-4" />
          </IconButton>
        )}
      </div>
      {tab === 'console' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-[0.75rem] leading-5 scrollbar-thin" data-testid="console" role="log">
          {view.console.length === 0 && <p className="font-sans text-sm text-muted">No messages.</p>}
          {view.console.map((line) => (
            <div key={line.id} className={cx('flex select-text gap-2', toneClass[line.tone])}>
              <span className="shrink-0 text-muted">{time(line.time)}</span>
              <span className="w-3 shrink-0 text-center">{toneMark[line.tone]}</span>
              <span className="min-w-0 break-words">{line.text}</span>
            </div>
          ))}
          <div ref={end} />
        </div>
      ) : view.play ? (
        <HistoryLog play={view.play} />
      ) : (
        <p className="p-3 text-sm text-muted">The history log records every change while a playtest runs. Start one with Playtest in the top bar.</p>
      )}
    </div>
  );
}

const kindClass: Partial<Record<PlayView['log'][number]['lines'][number]['kind'], string>> = {
  stage: 'font-semibold text-navy',
  turn: 'text-navy',
  end: 'font-semibold text-accent',
  out: 'text-accent',
  note: 'italic text-muted',
  change: 'text-ink',
  skipped: 'text-warn',
  setup: 'text-muted',
};

/**
 * The history log (SPEC: step backward and forward through it), step by step, grouped by
 * the stages it happened in. Clicking a step goes back (or forward) to it; steps after the
 * one in effect are dimmed until play goes on from there.
 */
function HistoryLog({ play }: { play: PlayView }) {
  const { dispatch } = usePanel();
  const current = useRef<HTMLDivElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' });
  }, [play.cursor, play.log.length, play.draft?.lines.length, play.waiting?.length]);
  const last = play.waiting ? 'waiting' : play.draft ? 'draft' : 'step';
  return (
    <div className="min-h-0 flex-1 overflow-y-auto py-1 text-[0.8125rem] leading-5 scrollbar-thin" data-testid="history-log" role="log">
      {play.log.map((step) => {
        const now = step.step === play.cursor;
        const later = step.step > play.cursor;
        return (
          <div
            key={step.step}
            ref={now && last === 'step' ? current : undefined}
            className={cx('cursor-pointer border-l-[3px] px-3 py-0.5', now ? 'border-accent bg-accent/8' : 'border-transparent hover:bg-raised', later && 'opacity-45')}
            onClick={() => dispatch({ type: 'play', action: { do: 'step', cursor: step.step } })}
            data-testid={`log-step-${step.step}`}
            title={now ? 'The step in effect' : later ? 'Go forward to here' : 'Step back to here'}
          >
            {step.lines.map((l, i) => (
              <div key={i} className={cx('select-text', kindClass[l.kind] ?? 'text-ink')} style={{ paddingLeft: l.depth * 12 }}>
                {l.kind === 'change' || l.kind === 'skipped' ? '· ' : ''}
                {l.text}
              </div>
            ))}
          </div>
        );
      })}
      {play.draft && (
        <div ref={last === 'draft' ? current : undefined} className="border-l-[3px] border-navy px-3 py-0.5" data-testid="log-draft">
          <div className="font-medium text-navy">{play.draft.seat}’s action, under way (End action to finish it):</div>
          {play.draft.lines.map((l, i) => (
            <div key={i} className="pl-3">
              · {l}
            </div>
          ))}
        </div>
      )}
      {play.waiting && (
        <div ref={current} className="border-l-[3px] border-accent px-3 py-0.5" data-testid="log-waiting">
          <div className="font-medium text-accent">Waiting for {play.ask?.seatName ?? 'an answer'}{play.ask ? '’s answer' : ''} (take back to undo what led to it):</div>
          {play.waiting.map((l, i) => (
            <div key={i} className={cx('select-text', kindClass[l.kind] ?? 'text-ink')} style={{ paddingLeft: 12 + l.depth * 12 }}>
              {l.kind === 'change' || l.kind === 'skipped' ? '· ' : ''}
              {l.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
