import type { AnimId, Appearance } from '@deadwood/shared';
import { memo, useEffect, useRef, useState } from 'react';
import type { ArtBaker, ArtStage } from '../../contracts';
import { Icon } from '../icons/Icon';
import { useServices } from '../services';
import { useReducedMotion } from './hooks';

const LIMIT = 260;
const cache = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

/** One bake at a time with a breath in between, so a full lobby or a shop page never freezes the interface. */
function bake(load: () => Promise<ArtBaker>, a: Appearance, size: number, full: boolean, anim: AnimId | undefined): Promise<string> {
  const key = `${size}|${full}|${anim ?? ''}|${JSON.stringify(a)}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const job = queue.then(async () => {
    const art = await load();
    const canvas = await art.bakePortrait(a, size, { full, ...(anim ? { anim } : {}) });
    const url = canvas.toDataURL('image/webp', 0.92);
    await new Promise((r) => setTimeout(r));
    return url;
  });
  queue = job.catch(() => undefined);
  job.catch(() => cache.delete(key));
  cache.set(key, job);
  const oldest = cache.keys().next();
  if (cache.size > LIMIT && !oldest.done) cache.delete(oldest.value);
  return job;
}

export const Portrait = memo(function Portrait({ appearance, size = 128, full = false, anim, alt = '', className = '' }: {
  appearance: Appearance; size?: number; full?: boolean; anim?: AnimId; alt?: string; className?: string;
}) {
  const { loadArt } = useServices();
  const [src, set] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    bake(loadArt, appearance, size, full, anim).then((u) => { if (live) set(u); }, () => { if (live) set(null); });
    return () => { live = false; };
  }, [loadArt, appearance, size, full, anim]);
  return (
    <span className={`portrait ${full ? 'portrait-full' : ''} ${className}`}>
      {src ? <img src={src} alt={alt} draggable={false} /> : <Icon name="user" {...(alt ? { label: alt } : {})} />}
    </span>
  );
});

/** Live 3D stage; whatever is behind it stays visible until the scene is up, or for good without WebGL. */
export function Stage({ scene, characters, className = '' }: { scene: 'menu' | 'closeup'; characters: { appearance: Appearance; anim: AnimId }[]; className?: string }) {
  const { loadArt } = useServices();
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<ArtStage | null>(null);
  const cast = useRef(characters);
  cast.current = characters;
  const still = useReducedMotion();
  const [ready, setReady] = useState(false);
  /** Whether the art side ever asked this canvas for a drawing context: if not, nothing will appear on it. */
  const [drawn, setDrawn] = useState(true);
  useEffect(() => {
    const holder = canvas.current;
    if (!holder) return;
    let live = true;
    let observer: ResizeObserver | null = null;
    // A canvas that lost its GL context cannot be reused, so each mount gets its own.
    const el = document.createElement('canvas');
    holder.replaceWith(el);
    let asked = false;
    const open = el.getContext.bind(el) as (...a: unknown[]) => RenderingContext | null;
    el.getContext = ((...a: unknown[]) => { asked = true; if (live) setDrawn(true); return open(...a); }) as typeof el.getContext;
    loadArt().then((art) => {
      if (!live) return;
      const s = art.mountStage(el, { scene });
      stage.current = s;
      const fit = () => { const r = (el.parentElement ?? el).getBoundingClientRect(); if (r.width > 0) s.resize(Math.round(r.width), Math.round(r.height)); };
      fit();
      s.setCharacters(cast.current);
      observer = new ResizeObserver(fit);
      if (el.parentElement) observer.observe(el.parentElement);
      setReady(true);
      if (!asked) setDrawn(false);
    }).catch((e: unknown) => console.warn('[ui] 3D stage unavailable', e));
    return () => {
      live = false;
      observer?.disconnect();
      stage.current?.dispose();
      stage.current = null;
      el.replaceWith(holder);
      setReady(false);
    };
  }, [loadArt, scene]);
  const key = JSON.stringify(characters);
  useEffect(() => { stage.current?.setCharacters(cast.current); }, [key]);
  const solo = scene === 'closeup' && !drawn ? characters[0] : undefined;
  return <>{solo ? <div className="stage-still-life" aria-hidden><Portrait appearance={solo.appearance} size={768} full anim={solo.anim} /></div> : null}<div className={`stage ${ready ? 'stage-on' : ''} ${still ? 'stage-still' : ''} ${className}`} aria-hidden><canvas ref={canvas} /></div></>;
}
