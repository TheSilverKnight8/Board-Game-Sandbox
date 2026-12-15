import { createStore } from '../createStore';
import { app } from '../store';
import { assetMime } from './model';

/**
 * Images and fonts made from asset files, for drawing faces. The main window takes the
 * bytes from the open project; a panel in a window of its own asks the main window for
 * them (`setAssetSource`). Each is loaded once per version of its bytes (its hash).
 */

type Loaded = { kind: 'loading' } | { kind: 'image'; img: HTMLImageElement } | { kind: 'font'; family: string } | { kind: 'failed' };

export type AssetSource = (id: string, hash: string) => Promise<{ data: Uint8Array; file: string } | null>;

const cache = new Map<string, Loaded>();

/** Bumped whenever an image or a font finishes loading, so whatever draws them can draw again. */
export const assetVersion = createStore({ n: 0 });
export const useAssetVersion = () => assetVersion.use((s) => s.n);

let source: AssetSource = async (id) => {
  const a = app.get().board?.assets.find((x) => x.id === id);
  return a ? { data: a.data, file: a.file } : null;
};

export function setAssetSource(s: AssetSource) {
  source = s;
}

const bump = () => assetVersion.set((s) => ({ n: s.n + 1 }));

function load(id: string, hash: string, want: 'image' | 'font') {
  const key = `${id}#${hash}`;
  if (cache.has(key)) return;
  cache.set(key, { kind: 'loading' });
  void source(id, hash)
    .then(async (got) => {
      if (!got) throw new Error('missing');
      const bytes = new Uint8Array(got.data);
      if (want === 'font') {
        const family = `bgds_${id.replace(/\W/g, '_')}_${hash}`;
        const face = new FontFace(family, bytes.buffer);
        await face.load();
        document.fonts.add(face);
        cache.set(key, { kind: 'font', family });
      } else {
        const url = URL.createObjectURL(new Blob([bytes], { type: assetMime(got.file) }));
        const img = new Image();
        img.decoding = 'async';
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('not an image'));
          img.src = url;
        });
        cache.set(key, { kind: 'image', img });
      }
      bump();
    })
    .catch(() => {
      cache.set(key, { kind: 'failed' });
      bump();
    });
}

/** The image of an asset, once it has loaded; null before (it starts loading) or when it cannot be drawn. */
export function assetImage(id: string, hash: string | undefined): HTMLImageElement | null {
  if (!hash) return null;
  const got = cache.get(`${id}#${hash}`);
  if (!got) load(id, hash, 'image');
  return got?.kind === 'image' ? got.img : null;
}

/** The CSS family name of a font asset, once it has loaded. */
export function assetFont(id: string, hash: string | undefined): string | null {
  if (!hash) return null;
  const got = cache.get(`${id}#${hash}`);
  if (!got) load(id, hash, 'font');
  return got?.kind === 'font' ? got.family : null;
}

/** Whether an asset could not be loaded (a broken image, say). */
export function assetFailed(id: string, hash: string | undefined): boolean {
  return !!hash && cache.get(`${id}#${hash}`)?.kind === 'failed';
}
