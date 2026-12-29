import type { TaskKind } from '@deadwood/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t, tm } from '../../i18n';
import { serverClock } from '../../net';
import { useMatch } from '../../state';
import { Icon, useEscape } from '../kit';
import { sfx, useServices } from '../services';
import { StopButton } from './Crisis';

interface Job {
  /** Tells how far along it is, 0..1; 1 finishes it. */
  progress: (k: number) => void;
}
const any = (n: number): number => Math.floor(Math.random() * n);

/** Strike while the marker crosses the bright band. Three nails. */
function Hammer({ progress }: Job) {
  const [hits, setHits] = useState(0);
  const [missed, setMissed] = useState(false);
  const mark = useRef<HTMLElement>(null);
  const at = useRef(0);
  const width = 0.26 - hits * 0.05;
  const zone = useMemo(() => 0.1 + Math.random() * (0.8 - width), [hits]); // eslint-disable-line react-hooks/exhaustive-deps -- a new band for each nail only
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const run = () => {
      const k = ((performance.now() - t0) / (1250 - hits * 180)) % 2;
      at.current = k < 1 ? k : 2 - k;
      if (mark.current) mark.current.style.left = `${at.current * 100}%`;
      raf = requestAnimationFrame(run);
    };
    run();
    return () => cancelAnimationFrame(raf);
  }, [hits]);
  const strike = () => {
    const good = at.current >= zone - 0.015 && at.current <= zone + width + 0.015;
    sfx(good ? 'gavel' : 'ui_error', 0.7);
    setMissed(!good);
    if (!good) return;
    setHits(hits + 1);
    progress((hits + 1) / 3);
  };
  return (
    <div className="job-hammer">
      <div className="nails" aria-hidden>{[0, 1, 2].map((i) => <i key={i} className={i < hits ? 'in' : ''} />)}</div>
      <div className="swing" aria-hidden><span style={{ left: `${zone * 100}%`, width: `${width * 100}%` }} /><b ref={mark} /></div>
      <button type="button" className={`btn btn-primary ${missed ? 'is-missed' : ''}`} autoFocus disabled={hits >= 3} onPointerDown={strike} onKeyDown={(e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); strike(); } }}><Icon name="hammer" />{t('task.hammer.do')}</button>
    </div>
  );
}

/** One arm down, then the other. It leaks if you stop. */
function Pump({ progress }: Job) {
  const [level, setLevel] = useState(0);
  const [side, setSide] = useState<0 | 1>(0);
  const full = level >= 1;
  useEffect(() => {
    if (full) return;
    const id = setInterval(() => setLevel((v) => (v >= 1 ? v : Math.max(0, v - 0.012))), 120);
    return () => clearInterval(id);
  }, [full]);
  useEffect(() => progress(level), [level, progress]);
  const push = (which: 0 | 1) => {
    if (which !== side || full) return;
    sfx('step_wood', 0.8);
    setSide(which === 0 ? 1 : 0);
    setLevel((v) => (v > 0.89 ? 1 : v + 0.11));
  };
  return (
    <div className="job-pump">
      <button type="button" className={`handle ${side === 0 ? 'up' : ''}`} onPointerDown={() => push(0)} onClick={(e) => { if (e.detail === 0) push(0); }}><Icon name="down" />{t('task.pump.left')}</button>
      <div className="tank" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} aria-label={t('task.pump.level')}><i style={{ height: `${level * 100}%` }} /></div>
      <button type="button" className={`handle ${side === 1 ? 'up' : ''}`} onPointerDown={() => push(1)} onClick={(e) => { if (e.detail === 0) push(1); }}><Icon name="down" />{t('task.pump.right')}</button>
    </div>
  );
}

const MARKS = ['horse', 'star', 'cactus'] as const;
/** Six things on the counter, three boxes with a brand each. */
function Sort({ progress }: Job) {
  const items = useMemo(() => Array.from({ length: 6 }, () => MARKS[any(3)]!), []);
  const [n, setN] = useState(0);
  const [wrong, setWrong] = useState<string | null>(null);
  const put = (mark: string) => {
    if (n >= items.length) return;
    if (items[n] !== mark) { sfx('ui_error'); setWrong(mark); return; }
    sfx('paper', 0.8);
    setWrong(null);
    setN(n + 1);
    progress((n + 1) / items.length);
  };
  return (
    <div className="job-sort">
      <div className="parcel-line" aria-live="polite">{items.slice(n, n + 3).map((m, i) => <span key={n + i} className={i === 0 ? 'now' : ''}><Icon name="parcel" size="3.4rem" /><Icon name={m} size="1.3rem" label={t(`task.sort.${m}`)} /></span>)}</div>
      <div className="boxes">{MARKS.map((m) => <button key={m} type="button" className={wrong === m ? 'is-missed' : ''} onClick={() => put(m)}><Icon name={m} size="2rem" />{t(`task.sort.${m}`)}</button>)}</div>
    </div>
  );
}

/** Short and long presses, as the paper strip says. */
function Morse({ progress }: Job) {
  const code = useMemo(() => { const c = Array.from({ length: 5 }, () => any(2) === 1); if (c.every((x) => x === c[0])) c[2] = !c[0]; return c; }, []);
  const [n, setN] = useState(0);
  const [bad, setBad] = useState(false);
  const from = useRef(0);
  const [down, setDown] = useState(false);
  const press = () => { if (from.current || n >= code.length) return; from.current = performance.now(); setDown(true); sfx('ui_click'); };
  const lift = () => {
    if (!from.current) return;
    const long = performance.now() - from.current > 260;
    from.current = 0;
    setDown(false);
    const ok = long === code[n];
    setBad(!ok);
    if (!ok) sfx('ui_error');
    const next = ok ? n + 1 : 0;
    setN(next);
    progress(next / code.length);
  };
  return (
    <div className="job-morse">
      <div className="strip" aria-label={code.map((l) => t(l ? 'task.morse.long' : 'task.morse.short')).join(', ')}>{code.map((l, i) => <i key={i} className={`${l ? 'long' : ''} ${i < n ? 'on' : i === n ? 'now' : ''}`} />)}</div>
      <button type="button" autoFocus className={`key ${down ? 'down' : ''} ${bad ? 'is-missed' : ''}`} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); press(); }} onPointerUp={lift} onPointerCancel={lift}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) press(); } }} onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') lift(); }}><Icon name="signal" size="2rem" />{t('task.morse.do')}</button>
    </div>
  );
}

const NOTCHES = 40;
/** Turn the dial to each number of the combination and hold it there. */
function Dial({ progress }: Job) {
  const code = useMemo(() => { const a = 6 + any(12); return [a, a + 14 + any(8), (a + 4 + any(6)) % NOTCHES].map((x) => x % NOTCHES); }, []);
  const [at, setAt] = useState(0);
  const [n, setN] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const grab = useRef<number | null>(null);
  const spin = useRef(0);
  const angle = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) / (2 * Math.PI)) * NOTCHES; };
  const turn = useCallback((d: number) => { spin.current = (spin.current + d + NOTCHES) % NOTCHES; const v = Math.round(spin.current) % NOTCHES; setAt((old) => { if (old !== v) sfx('ui_hover', 0.8); return v; }); }, []);
  useEffect(() => {
    if (n >= code.length || at !== code[n]) return;
    const id = setTimeout(() => { sfx('door_close', 0.6); setN(n + 1); progress((n + 1) / code.length); }, 420);
    return () => clearTimeout(id);
  }, [at, n, code, progress]);
  return (
    <div className="job-dial">
      <ol className="combination">{code.map((c, i) => <li key={i} className={i < n ? 'on' : i === n ? 'now' : ''}>{c}</li>)}</ol>
      <div className="dial-row">
        <button type="button" aria-label={t('task.dial.less')} onClick={() => turn(-1)}><Icon name="minus" /></button>
        <div
          ref={box} className="dial" role="slider" tabIndex={0} aria-label={t('task.dial.do')} aria-valuemin={0} aria-valuemax={NOTCHES - 1} aria-valuenow={at} style={{ '--at': `${-(at / NOTCHES) * 360}deg` } as React.CSSProperties}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); grab.current = angle(e); }} onPointerUp={() => { grab.current = null; }} onWheel={(e) => turn(e.deltaY > 0 ? 1 : -1)}
          onPointerMove={(e) => { if (grab.current === null) return; const a = angle(e); let d = grab.current - a; if (d > NOTCHES / 2) d -= NOTCHES; if (d < -NOTCHES / 2) d += NOTCHES; grab.current = a; turn(d); }}
        ><span className="dial-face">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ transform: `rotate(${i * 45}deg)` }}>{i * 5}</i>)}</span><b className="num">{at}</b></div>
        <button type="button" aria-label={t('task.dial.more')} onClick={() => turn(1)}><Icon name="plus" /></button>
      </div>
    </div>
  );
}

/** Rub every stain away. */
function Sweep({ progress }: Job) {
  const spots = useMemo(() => Array.from({ length: 16 }, (_, i) => ({ x: 6 + (i % 4) * 25 + any(14), y: 8 + Math.floor(i / 4) * 24 + any(12), s: 0.8 + Math.random() * 0.7, r: any(360) })), []);
  const [gone, setGone] = useState<ReadonlySet<number>>(new Set());
  const wipe = (i: number) => {
    if (gone.has(i)) return;
    const next = new Set(gone).add(i);
    if (next.size % 3 === 1) sfx('step_sand', 0.9);
    setGone(next);
    progress(next.size / spots.length);
  };
  return (
    <div className="job-sweep">
      {spots.map((p, i) => <button key={i} type="button" aria-label={t('task.sweep.spot', { n: i + 1 })} disabled={gone.has(i)} className={gone.has(i) ? 'gone' : ''} style={{ left: `${p.x}%`, top: `${p.y}%`, scale: String(p.s), rotate: `${p.r}deg` }} onPointerEnter={() => wipe(i)} onClick={() => wipe(i)} />)}
    </div>
  );
}

const JOBS: Record<TaskKind, (p: Job) => React.ReactNode> = { hammer: Hammer, pump: Pump, sort: Sort, morse: Morse, dial: Dial, sweep: Sweep };

/** The job in hand. Not a dialog: the street stays in view, and walking away drops the work. */
export function TaskOverlay() {
  const task = useMatch((s) => s.self?.task ?? null);
  return task ? <TaskCard key={`${task.itemId}:${task.readyAt}`} itemId={task.itemId} kind={task.kind} title={tm(task.title)} readyAt={task.readyAt} /> : null;
}
function TaskCard({ itemId, kind, title, readyAt }: { itemId: string; kind: TaskKind; title: string; readyAt: number }) {
  const { game } = useServices();
  const [k, setK] = useState(0);
  const done = k >= 1;
  const stop = () => { void game.command('player:interact', { targetId: itemId, option: 'stop' }, { quiet: true }); };
  useEscape(stop);
  useEffect(() => {
    if (!done) return;
    // The server does not take a job done in no time: the last touches fill the rest.
    const id = setTimeout(() => void game.command('player:interact', { targetId: itemId, option: 'done' }), Math.max(250, readyAt - serverClock.now() + 80));
    return () => clearTimeout(id);
  }, [done, game, itemId, readyAt]);
  const Work = JOBS[kind];
  return (
    <section className={`task paper task-${kind} ${done ? 'is-done' : ''}`} aria-label={title}>
      <header><Icon name="parcel" /><h2>{title}</h2><StopButton onStop={stop} /></header>
      <p className="task-how">{t(`task.${kind}.how`)}</p>
      <div className="task-work" inert={done}><Work progress={setK} /></div>
      <span className="meter" aria-hidden><i style={{ width: `${k * 100}%` }} /></span>
      {done ? <p className="task-done stamp-big" role="status">{t('task.done')}</p> : null}
    </section>
  );
}
