import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, PanelBottom, PanelLeft, PanelRight } from 'lucide-react';
import { IconButton, cx } from '../components/ui';
import { pageToScreen } from '../lib/desktop/panelWindows';
import { DOCK_LIMITS, PANELS, dockPanel, floatPanel, layout, setDockSize, type DockSide, type Rect } from '../lib/layout';
import { isDesktop } from '../lib/platform';
import type { PanelId } from '../lib/store';
import { PANEL_COMPONENTS } from '../panels/registry';

/** How far a header must be dragged before it is a drag. */
const DRAG_START = 6;
/** How far outside its dock a panel must be let go to float. */
const OUT_BY = 24;

function defaultFloatSize(id: PanelId, docked: DOMRect): { width: number; height: number } {
  return PANELS[id].dock === 'bottom' ? { width: 620, height: Math.max(220, docked.height) } : { width: Math.max(260, docked.width), height: 460 };
}

/**
 * Floats a panel at a point in the page. In the desktop app that is a window of its own
 * at the same place on screen; in a browser it floats over the canvas.
 */
async function floatAt(id: PanelId, pageRect: Rect, container: HTMLElement | null) {
  if (isDesktop) {
    const at = await pageToScreen(pageRect.x, pageRect.y);
    floatPanel(id, { ...pageRect, x: at.x, y: at.y });
  } else {
    const box = container?.getBoundingClientRect();
    floatPanel(id, { ...pageRect, x: pageRect.x - (box?.left ?? 0), y: pageRect.y - (box?.top ?? 0) });
  }
}

const dockIcon: Record<DockSide, ReactNode> = {
  left: <PanelLeft className="size-3.5" />,
  right: <PanelRight className="size-3.5" />,
  bottom: <PanelBottom className="size-3.5" />,
};

/**
 * A docked panel: a header to drag it out by, and the panel itself. A dock that holds
 * several panels (the bottom one) shows them as tabs; dragging the header floats the one
 * showing.
 */
export function DockedPanel({ id, container, tabs }: { id: PanelId; container: React.RefObject<HTMLElement | null>; tabs?: PanelId[] }) {
  const frame = useRef<HTMLElement>(null);
  const [ghost, setGhost] = useState<Rect | null>(null);
  const Panel = PANEL_COMPONENTS[id];

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const header = e.currentTarget as HTMLElement;
    header.setPointerCapture(e.pointerId);
    const docked = frame.current!.getBoundingClientRect();
    const size = defaultFloatSize(id, docked);
    const grab = { x: Math.min(e.clientX - docked.left, size.width - 40), y: e.clientY - docked.top };
    const start = { x: e.clientX, y: e.clientY };
    let dragging = false;
    let last: Rect | null = null;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_START) return;
      dragging = true;
      last = { x: ev.clientX - grab.x, y: ev.clientY - grab.y, ...size };
      setGhost(last);
    };
    const up = (ev: PointerEvent) => {
      header.removeEventListener('pointermove', move);
      header.removeEventListener('pointerup', up);
      header.removeEventListener('pointercancel', up);
      setGhost(null);
      if (!dragging || !last || ev.type === 'pointercancel') return;
      const outside = ev.clientX < docked.left - OUT_BY || ev.clientX > docked.right + OUT_BY || ev.clientY < docked.top - OUT_BY || ev.clientY > docked.bottom + OUT_BY;
      if (outside) void floatAt(id, last, container.current);
    };
    header.addEventListener('pointermove', move);
    header.addEventListener('pointerup', up);
    header.addEventListener('pointercancel', up);
  };

  const floatButton = () => {
    const docked = frame.current!.getBoundingClientRect();
    const size = defaultFloatSize(id, docked);
    const box = container.current!.getBoundingClientRect();
    void floatAt(id, { x: box.left + (box.width - size.width) / 2, y: box.top + Math.max(40, (box.height - size.height) / 3), ...size }, container.current);
  };

  return (
    <section ref={frame} className="flex h-full min-h-0 flex-col bg-bg" aria-label={PANELS[id].title} data-testid={`panel-${id}`}>
      <header onPointerDown={onPointerDown} className="chrome flex h-8 shrink-0 cursor-grab items-center gap-2 border-b border-line bg-raised/60 pl-3 pr-1 active:cursor-grabbing" title="Drag out to float">
        {tabs && tabs.length > 1 ? (
          <div role="tablist" aria-label="Panels" className="-ml-1.5 flex min-w-0 items-center gap-0.5">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={t === id}
                onClick={() => layout.set({ bottomTab: t })}
                className={cx('label-caps h-6 truncate rounded-md px-1.5 text-[0.75rem]', t === id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}
              >
                {PANELS[t].title}
              </button>
            ))}
          </div>
        ) : (
          <span className="label-caps truncate text-[0.75rem]">{PANELS[id].title}</span>
        )}
        <div className="flex-1" />
        <IconButton label={isDesktop ? 'Float in its own window' : 'Float'} onClick={floatButton} className="size-6">
          <ExternalLink className="size-3.5" />
        </IconButton>
      </header>
      <div className="min-h-0 flex-1">
        <Panel />
      </div>
      {ghost && <div className="pointer-events-none fixed z-40 rounded-xl border-2 border-dashed border-accent bg-accent/5" style={{ left: ghost.x, top: ghost.y, width: ghost.width, height: ghost.height }} />}
    </section>
  );
}

/** The edge of a dock, dragged to resize it. */
export function Splitter({ side }: { side: DockSide }) {
  const onPointerDown = (e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, size: layout.get()[side] };
    const move = (ev: PointerEvent) => {
      const d = side === 'left' ? ev.clientX - start.x : side === 'right' ? start.x - ev.clientX : start.y - ev.clientY;
      setDockSize(side, start.size + d);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const [lo, hi] = DOCK_LIMITS[side];
  return (
    <div
      role="separator"
      aria-orientation={side === 'bottom' ? 'horizontal' : 'vertical'}
      aria-valuemin={lo}
      aria-valuemax={hi}
      onPointerDown={onPointerDown}
      className={cx(
        'chrome absolute z-10 bg-line transition-colors hover:bg-navy/40',
        side === 'left' && 'inset-y-0 right-0 w-px cursor-col-resize after:absolute after:inset-y-0 after:-left-1 after:-right-1',
        side === 'right' && 'inset-y-0 left-0 w-px cursor-col-resize after:absolute after:inset-y-0 after:-left-1 after:-right-1',
        side === 'bottom' && 'inset-x-0 top-0 h-px cursor-row-resize after:absolute after:inset-x-0 after:-top-1 after:-bottom-1',
      )}
    />
  );
}

/** A panel floating over the canvas (browser only; the desktop app gives it a window). */
export function FloatingOverlay({ id, rect }: { id: PanelId; rect: Rect }) {
  const [live, setLive] = useState(rect);
  useEffect(() => {
    setLive(rect);
  }, [rect]);
  const Panel = PANEL_COMPONENTS[id];

  const drag = (mode: 'move' | 'resize') => (e: React.PointerEvent) => {
    if (e.button !== 0 || (mode === 'move' && (e.target as HTMLElement).closest('button'))) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, rect: live };
    let next = live;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      next =
        mode === 'move'
          ? { ...start.rect, x: start.rect.x + dx, y: Math.max(0, start.rect.y + dy) }
          : { ...start.rect, width: Math.max(220, start.rect.width + dx), height: Math.max(140, start.rect.height + dy) };
      setLive(next);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      floatPanel(id, next);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  return (
    <section
      className="absolute z-20 flex flex-col overflow-hidden rounded-xl border border-line bg-bg shadow-pop"
      style={{ left: live.x, top: live.y, width: live.width, height: live.height }}
      aria-label={PANELS[id].title}
      data-testid={`floating-${id}`}
    >
      <header onPointerDown={drag('move')} className="chrome flex h-8 shrink-0 cursor-grab items-center gap-2 border-b border-line bg-raised pl-3 pr-1 active:cursor-grabbing">
        <span className="label-caps truncate text-[0.75rem]">{PANELS[id].title}</span>
        <div className="flex-1" />
        <IconButton label="Dock" onClick={() => dockPanel(id)} className="size-6">
          {dockIcon[PANELS[id].dock]}
        </IconButton>
      </header>
      <div className="min-h-0 flex-1">
        <Panel />
      </div>
      <div onPointerDown={drag('resize')} className="absolute bottom-0 right-0 size-4 cursor-nwse-resize" aria-hidden />
    </section>
  );
}

export { dockIcon };
