import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { sfx } from '../services';

type Variant = 'primary' | 'brass' | 'dark' | 'ink' | 'quiet';
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  icon?: string;
  busy?: boolean;
  /** Sound on click; most actions use the default. */
  sound?: 'ui_click' | 'ui_open' | 'ui_close' | 'vote' | null;
}
export function Button({ variant = 'dark', size = 'md', icon, busy, sound = 'ui_click', className = '', children, onClick, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button" className={`btn btn-${variant} btn-${size} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse' && !disabled) sfx('ui_hover'); }}
      onClick={(e) => { if (sound) sfx(sound); onClick?.(e); }}
      {...rest}
    >
      {busy ? <span className="spin" aria-hidden /> : icon ? <Icon name={icon} /> : null}
      {children !== undefined && <span>{children}</span>}
    </button>
  );
}

/** `label` is mandatory: it is both the accessible name and the tooltip. */
export function IconButton({ icon, label, className = '', tip = 'top', badge, sound = 'ui_click', onClick, ...rest }: Omit<ButtonProps, 'children'> & {
  icon: string; label: string; tip?: 'top' | 'bottom' | 'left' | 'right'; badge?: number;
}) {
  const { variant: _v, size: _s, busy: _b, ...dom } = rest;
  return (
    <button
      type="button" className={`ibtn ${className}`} aria-label={badge ? `${label} (${badge})` : label} data-tip={label} data-tip-at={tip}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') sfx('ui_hover'); }}
      onClick={(e) => { if (sound) sfx(sound); onClick?.(e); }}
      {...dom}
    >
      <Icon name={icon} />
      {badge ? <span className="badge" aria-hidden>{badge > 9 ? '9+' : badge}</span> : null}
    </button>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={`field ${error ? 'field-bad' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children(id, note ? `${id}-n` : undefined)}
      {note ? <p id={`${id}-n`} className="field-note" role={error ? 'alert' : undefined}>{note}</p> : null}
    </div>
  );
}
export function TextField({ label, hint, error, ...input }: { label: string; hint?: ReactNode; error?: string | null } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, by) => <input id={id} className="input" aria-invalid={error ? true : undefined} aria-describedby={by} spellCheck={false} {...input} />}
    </Field>
  );
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} className="toggle" onClick={() => { sfx('ui_click'); onChange(!checked); }}>
      <span className="toggle-text">{label}{hint ? <small>{hint}</small> : null}</span>
      <span className="toggle-track" aria-hidden><span className="toggle-knob" /></span>
    </button>
  );
}

export function Slider({ label, value, min, max, step, format, onChange, disabled }: {
  label: string; value: number; min: number; max: number; step: number; format?: (v: number) => string; onChange: (v: number) => void; disabled?: boolean;
}) {
  const id = useId();
  const text = format ? format(value) : String(value);
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{text}</output>
      <input
        id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-valuetext={text}
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function Stepper({ label, value, min, max, step = 1, format, onChange, disabled }: {
  label: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; onChange: (v: number) => void; disabled?: boolean;
}) {
  const set = (v: number) => { sfx('ui_click'); onChange(Math.min(max, Math.max(min, v))); };
  return (
    <div className="stepper" role="group" aria-label={label}>
      <span className="stepper-label">{label}</span>
      <button type="button" className="step" aria-label={`${label} −`} disabled={disabled || value <= min} onClick={() => set(value - step)}><Icon name="minus" /></button>
      <span className="stepper-value" aria-live="polite">{format ? format(value) : value}</span>
      <button type="button" className="step" aria-label={`${label} +`} disabled={disabled || value >= max} onClick={() => set(value + step)}><Icon name="plus" /></button>
    </div>
  );
}

export interface Option<T extends string> { value: T; label: string; icon?: string; count?: number }
export function Segmented<T extends string>({ label, value, options, onChange, disabled, tabs, className = '' }: {
  label: string; value: T; options: readonly Option<T>[]; onChange: (v: T) => void; disabled?: boolean;
  /** Render as tabs rather than a radio group. */
  tabs?: boolean; className?: string;
}) {
  const move = (delta: number) => {
    const i = options.findIndex((o) => o.value === value);
    const next = options[(i + delta + options.length) % options.length];
    if (next) { sfx('ui_click'); onChange(next.value); }
  };
  return (
    <div
      role={tabs ? 'tablist' : 'radiogroup'} aria-label={label} className={`${tabs ? 'tabs' : 'segmented'} ${className}`}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!d || disabled) return;
        e.preventDefault();
        e.stopPropagation();
        move(d);
        const box = e.currentTarget;
        requestAnimationFrame(() => box.querySelector<HTMLElement>('[tabindex="0"]')?.focus());
      }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value} type="button" role={tabs ? 'tab' : 'radio'} {...(tabs ? { 'aria-selected': on } : { 'aria-checked': on })}
            tabIndex={on ? 0 : -1} disabled={disabled} className={on ? 'on' : ''} onClick={() => { sfx('ui_click'); onChange(o.value); }}
          >
            {o.icon ? <Icon name={o.icon} /> : null}<span>{o.label}</span>{o.count ? <b className="count">{o.count}</b> : null}
          </button>
        );
      })}
    </div>
  );
}
