import { memo } from 'react';
import { useReducedMotion } from '../kit/hooks';

const spread = (n: number, fn: (i: number, k: number) => React.CSSProperties) => Array.from({ length: n }, (_, i) => fn(i, ((i * 0.618034) % 1)));

/** Ambient particles bought in the shop, shown around the player's own figure. */
export const EffectLayer = memo(function EffectLayer({ effect }: { effect: string }) {
  const still = useReducedMotion();
  if (effect === 'effect_none' || still) return null;
  const kind = effect.replace('effect_', '');
  return (
    <span className={`fx fx-${kind}`} aria-hidden>
      {spread(kind === 'dust' ? 9 : 12, (i, k) => ({ left: `${8 + k * 84}%`, top: `${kind === 'dust' ? 78 + (i % 3) * 7 : 10 + ((i * 29) % 80)}%`, animationDelay: `${-(i * 0.7)}s`, animationDuration: `${3 + (i % 4)}s` })).map((style, i) => <i key={i} style={style} />)}
    </span>
  );
});

/** Celebration on the player's own victory screen. */
export const VictoryLayer = memo(function VictoryLayer({ victory }: { victory: string }) {
  const still = useReducedMotion();
  if (still) return null;
  const gold = victory === 'victory_gold_rain';
  return (
    <span className={`victory-fx ${gold ? 'gold' : 'hats'}`} aria-hidden>
      {spread(gold ? 46 : 14, (i, k) => ({ left: `${k * 100}%`, animationDelay: `${(i % 12) * 0.22}s`, animationDuration: `${2.6 + (i % 5) * 0.4}s`, '--spin': `${(i % 2 ? 1 : -1) * (180 + i * 20)}deg` }) as React.CSSProperties).map((style, i) => (
        <i key={i} style={style}>{gold ? null : <svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.5 16.500c2.500 2 5.800 2.700 9.500 2.700s7-.7 9.500-2.700c-1.700.3-3.200 0-4.300-.8L15.600 8c-.3-1.500-1.700-2.200-2.600-1.300-.6.6-1.400.6-2 0C10.100 5.800 8.700 6.500 8.400 8l-1.600 7.700c-1.100.8-2.600 1.100-4.300.8Z" /></svg>}</i>
      ))}
    </span>
  );
});
