import { useEffect, useMemo, useRef } from 'react';
import type { Component, Face, Template } from '../lib/things/model';
import { useAssetVersion } from '../lib/things/assetCache';
import { drawFace } from '../lib/things/render';
import { usePanel } from './context';

/** A face of a template drawn small, filled with a component's data (or its field names). */
export function FaceCanvas({ template, face, component, maxW, maxH, seat = 0, className }: { template: Template; face?: Face; component: Component | null; maxW: number; maxH: number; seat?: number; className?: string }) {
  const { view } = usePanel();
  const ref = useRef<HTMLCanvasElement>(null);
  const version = useAssetVersion();
  const assetList = view.things?.assets;
  const assets = useMemo(() => new Map((assetList ?? []).map((a) => [a.id, { hash: a.hash }])), [assetList]);
  const seatColor = view.things?.players.seats[seat]?.color ?? null;
  const f = face ?? template.faces[0];
  const scale = Math.min(maxH / template.size.h, maxW / template.size.w);
  const w = Math.max(4, Math.round(template.size.w * scale));
  const h = Math.max(4, Math.round(template.size.h * scale));
  useEffect(() => {
    const c = ref.current!;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    ctx.clearRect(0, 0, template.size.w, template.size.h);
    drawFace(ctx, { template, face: f, component, seatColor, assets });
  }, [template, f, component, assets, version, w, h, scale, seatColor]);
  return <canvas ref={ref} style={{ width: w, height: h }} className={className} aria-label={`${f.name} face`} role="img" />;
}
