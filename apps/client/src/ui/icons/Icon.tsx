import { ICONS, type IconName } from './paths';

/** Ids from the content data that reuse a drawing. Everything else resolves to a drawing with the same name. */
const ALIASES: Record<string, IconName> = {
  star: 'sheriff', handcuffs: 'deputy', medkit: 'doctor', magnifier: 'investigation', coffin: 'undertaker', lantern: 'watchman', mug: 'bartender', cross: 'priest',
  letter: 'postman', quill: 'forger', mask: 'con_artist', sack: 'thief', spyglass: 'spy', vial: 'poison', bottle: 'poisoner', revolver: 'gunslinger', crate: 'smuggler',
  cards: 'gambler', poster: 'wanted', cactus: 'survivor', shovel: 'grave_robber', eye: 'witness', wind: 'sandstorm', lamp_off: 'lantern_off',
  coins: 'dollar', people: 'users', antidote: 'poisoner', gold: 'thief', dollars: 'dollar', sole: 'boot', flowers: 'parcel',
};
export const knownIcon = (name: string): boolean => name in ICONS || name in ALIASES;
export const resolveIcon = (name: string | undefined, fallback: IconName = 'scroll'): IconName =>
  name === undefined ? fallback : name in ICONS ? (name as IconName) : (ALIASES[name] ?? fallback);

export function Icon({ name, size, label, fallback }: { name: string; size?: string; label?: string; fallback?: IconName }) {
  return (
    <svg
      className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"
      style={size ? { width: size, height: size } : undefined}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {ICONS[resolveIcon(name, fallback)]}
    </svg>
  );
}

/**
 * Cattle brands: a mark per seat, so nobody has to be recognised by colour alone (map, replay, votes).
 */
const BRANDS = [
  <path key="0" d="M5 19V9a7 7 0 0 1 14 0v10M5 19h3M16 19h3" />, // horseshoe
  <path key="1" d="M4 8h16M7 8v10M17 8v10M7 13h10" />, // rail
  <path key="2" d="M12 4 5 12l7 8 7-8ZM12 9v6" />, // diamond
  <path key="3" d="M4 16c4 0 4-8 8-8s4 8 8 8" />, // wave
  <path key="4" d="M12 4v16M5 8l14 8M19 8 5 16" />, // spur
  <path key="5" d="M5 5h14L5 19h14" />, // Z
  <path key="6" d="M12 20V11M5 5c0 4 3 6 7 6s7-2 7-6" />, // horns
  <path key="7" d="M6 6h12v12H6ZM6 6l12 12" />, // box
  <path key="8" d="M4 18 12 5l8 13ZM8.5 12h7" />, // rafter
  <path key="9" d="M8 4v16M8 12h9M17 7v10" />, // key
  <path key="10" d="M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 5v14" />, // circle bar
  <path key="11" d="M5 7l7 5-7 5M12 7l7 5-7 5" />, // running arrows
];
export function Brand({ seat, size }: { seat: number; size?: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={size ? { width: size, height: size } : undefined}>
      {BRANDS[seat % BRANDS.length]}
    </svg>
  );
}
/** Same marks as canvas paths. */
export const BRAND_PATHS = BRANDS.map((b) => (b.props as { d: string }).d);
