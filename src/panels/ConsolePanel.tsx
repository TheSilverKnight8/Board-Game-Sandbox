import { useEffect, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';
import { IconButton, Segmented, cx } from '../components/ui';
import { usePanel } from './context';

const toneClass = { info: 'text-ink', ok: 'text-navy', warn: 'text-warn', error: 'text-danger' } as const;
const toneMark = { info: '·', ok: '✓', warn: '!', error: '✕' } as const;

function time(t: number) {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

/**
 * The console and log (SPEC: Editors and tooling). The console has the editor's
 * messages: what was opened, saved and packed, and anything that went wrong. The log is
 * the history log, which fills once games run in playtest (Stage 4).
 */
export function ConsolePanel() {
  const { view, dispatch } = usePanel();
  const [tab, setTab] = useState<'console' | 'log'>('console');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [view.console.length, tab]);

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
      ) : (
        <p className="p-3 text-sm text-muted">The history log records every change once a game runs in playtest (Stage 4).</p>
      )}
    </div>
  );
}
