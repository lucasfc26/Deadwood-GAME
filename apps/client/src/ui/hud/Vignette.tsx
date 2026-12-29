import { memo, type ReactNode } from 'react';

/** Newspaper woodcuts. Cross-hatching comes from a shared pattern so every cut looks like the same press. */
const CUTS: Record<string, ReactNode> = {
  crime: <><path d="M0 74h160v26H0Z" fill="url(#hatch)" /><path d="M46 78c6-9 16-10 26-9l18-4c8-1 12 4 10 8l18 4c4 1 4 6-1 6H52c-6 0-9-2-6-5Z" fill="currentColor" /><path d="M30 76c3-8 14-9 17-2l4 1c3 1 2 4-1 4H32c-5 0-6-2-2-3Z" fill="currentColor" /><path d="M118 74V26M112 26h12M112 26c0-8 12-8 12 0v10h-12Z" /><path d="M106 60 96 68M130 60l10 8M118 44l-28 20M118 44l28 20" strokeDasharray="2 3" /></>,
  quiet: <><circle cx="122" cy="26" r="13" fill="url(#hatch)" /><path d="M0 82h160M10 82V56h18v26M28 82V44l14-12 14 12v38M56 82V60h26v22M82 82V36h22v46M104 82V58h34v24" fill="url(#hatch-l)" /><path d="M36 52h10v10H36zM90 46h7v9h-7zM64 68h9v8h-9z" fill="currentColor" /><path d="M8 18h26M18 24h30M60 14h20" /></>,
  gun: <><path d="M20 40h86v12H64l-6 24H40l8-24c-14 0-22-4-28-12Z" fill="url(#hatch)" /><path d="M20 40h86v12H64l-6 24H40l8-24c-14 0-22-4-28-12Z" /><path d="m114 46 34-20M114 46h40M114 46l34 20M114 46l22-28M114 46l22 28" strokeWidth="2.6" /></>,
  theft: <><path d="M52 34c-18 12-26 26-26 38 0 12 10 16 34 16s34-4 34-16c0-12-8-26-26-38Z" fill="url(#hatch)" /><path d="M52 34c-18 12-26 26-26 38 0 12 10 16 34 16s34-4 34-16c0-12-8-26-26-38ZM48 18l6 14h12l6-14c-8 4-16 4-24 0Z" /><path d="M66 56c-8-6-16 2-6 6s2 14-8 8M60 50v26" strokeWidth="3" /><path d="M108 84c2-8 20-8 22 0M112 70c2-6 16-6 18 0M124 56c2-4 12-4 14 0" fill="currentColor" /></>,
  storm: <path d="M8 26h92c16 0 16-18 2-16M20 40h112c18 0 18 20 2 18M4 54h84M24 68h96c14 0 14 16 0 15M10 84h70M104 40h30" strokeWidth="3" />,
  train: <><path d="M0 86h160M6 92h12M30 92h12M54 92h12M78 92h12M102 92h12M126 92h12" /><path d="M20 44h62V28h36v48H20Z" fill="url(#hatch)" /><path d="M20 44h62V28h36v48H20ZM78 28h44M30 44V30h10v14M90 36h16v14H90ZM20 76 8 86" /><circle cx="36" cy="78" r="9" fill="currentColor" /><circle cx="62" cy="78" r="9" fill="currentColor" /><circle cx="104" cy="78" r="9" fill="currentColor" /><path d="M36 26c-6-10 8-14 14-10 4-10 22-8 22 0 12-4 18 6 12 10" /></>,
  bank: <><path d="M20 40 80 14l60 26ZM24 82h112M18 90h124" fill="url(#hatch)" /><path d="M32 44v36M50 44v36M110 44v36M128 44v36" strokeWidth="5" /><circle cx="80" cy="62" r="17" fill="url(#hatch)" /><circle cx="80" cy="62" r="17" /><path d="M80 50v24M68 62h24" strokeWidth="3" /></>,
  wanted: <><path d="M50 8h60v84H50Z" fill="url(#hatch-l)" /><path d="M50 8h60v84H50ZM60 20h40M60 82h40" strokeWidth="3" /><path d="M66 46c-6 0-10-2-10-4 8 0 10-2 12-10 1-5 4-6 7-4 3 2 7 2 10 0 3-2 6-1 7 4 2 8 4 10 12 10 0 2-4 4-10 4M68 48c0 12 5 18 12 18s12-6 12-18" fill="currentColor" /></>,
  fire: <><path d="M40 90V50l40-22 40 22v40Z" fill="url(#hatch-l)" /><path d="M40 90V50l40-22 40 22v40M0 90h160M66 90V66h28v24" strokeWidth="2.6" /><path d="M52 46c-8-12 4-18 2-30 10 6 12 16 8 22 6-4 6-14 14-22-2 12 10 16 6 28 6-4 8-10 6-16 10 8 12 20 2 26M34 84c-8-10 2-16 0-26 10 8 10 18 6 26M124 86c10-10 0-18 4-30-12 6-14 20-8 30" fill="currentColor" /></>,
  leak: <><path d="M22 34h58v16H22ZM80 28h14v28H80Z" fill="url(#hatch)" /><path d="M22 34h58v16H22ZM80 28h14v28H80ZM52 34V20M38 20h28" strokeWidth="3" /><path d="M94 36c18 0 24 14 24 40M94 44c10 0 14 12 14 32M94 50c4 2 6 12 6 26" strokeWidth="2.6" /><path d="M56 84c20-8 70-10 92 0-16 8-76 8-92 0Z" fill="url(#hatch-l)" /><path d="m134 22-10 18h10l-8 18" strokeWidth="3.4" /></>,
  medal: <><path d="M56 8h48L90 44H70Z" fill="url(#hatch)" /><path d="M56 8h48L90 44H70ZM80 8v36" /><circle cx="80" cy="66" r="24" fill="url(#hatch-l)" /><circle cx="80" cy="66" r="24" strokeWidth="3" /><path d="m80 48 5 12 13 1-10 8 3 13-11-7-11 7 3-13-10-8 13-1Z" fill="currentColor" /><path d="M24 30l12 8M20 60h14M136 30l-12 8M140 60h-14" strokeWidth="3" /></>,
  dark: <><path d="M80 10v14M66 24h28l6 48H60Z" fill="currentColor" /><path d="M56 72h48v12H56ZM68 24c0-14 24-14 24 0" /><path d="M20 20l16 10M140 20l-16 10M14 50h20M146 50h-20M20 82l16-10M140 82l-16-10" strokeDasharray="3 4" /></>,
  poison: <><path d="M68 10h24M72 10v22M88 10v22" /><path d="M72 32h16c18 7 28 20 28 34 0 14-12 24-36 24S44 80 44 66c0-14 10-27 28-34Z" fill="url(#hatch)" /><path d="M72 32h16c18 7 28 20 28 34 0 14-12 24-36 24S44 80 44 66c0-14 10-27 28-34Z" /><circle cx="70" cy="62" r="6" fill="currentColor" /><circle cx="90" cy="62" r="6" fill="currentColor" /><path d="M74 78v-4M80 78v-4M86 78v-4" strokeWidth="3" /></>,
  letter: <><path d="M26 24h108v62H26Z" fill="url(#hatch-l)" /><path d="M26 24h108v62H26ZM26 24l54 38 54-38M26 86l40-34M134 86 94 52" strokeWidth="2.4" /><circle cx="80" cy="64" r="9" fill="currentColor" /></>,
  bell: <><path d="M80 10v10" strokeWidth="4" /><path d="M58 70c6-8 4-22 6-32 2-12 9-18 16-18s14 6 16 18c2 10 0 24 6 32 3 4 3 6-2 6H60c-5 0-5-2-2-6Z" fill="url(#hatch)" /><path d="M58 70c6-8 4-22 6-32 2-12 9-18 16-18s14 6 16 18c2 10 0 24 6 32 3 4 3 6-2 6H60c-5 0-5-2-2-6Z" /><circle cx="80" cy="83" r="6" fill="currentColor" /><path d="M42 30c-8 10-8 24 0 34M30 22c-14 16-14 36 0 50M118 30c8 10 8 24 0 34M130 22c14 16 14 36 0 50" /></>,
  window: <><path d="M48 12h64v66H48Z" fill="url(#hatch-l)" /><path d="M48 12h64v66H48ZM80 12v66M48 45h64M40 82h80" strokeWidth="3" /><path d="m84 16 10 12-6 8 12 14-8 10 10 14V16Z" fill="currentColor" /><path d="m118 60 10-6 4 10ZM126 80l12-4-2 10ZM30 88l8-6 3 8Z" fill="currentColor" /></>,
  fight: <><path d="M0 88h160" /><path d="M44 86 58 40l8 2-12 45ZM58 40l34-14 5 9-32 14ZM92 26l6-18 6 2-6 22ZM74 60l30 24M112 86l8-32 7 2-6 31Z" fill="url(#hatch)" /><path d="M44 86 58 40l8 2-12 45M58 40l34-14 5 9-32 14M92 26l6-18 6 2-6 22M74 60l30 24M112 86l8-32 7 2-6 31" /><path d="M24 26l10 8M18 44h12M136 24l-10 8M144 42h-12" strokeWidth="3" /></>,
  silhouette: <><path d="M36 92V20c0-8 88-8 88 0v72" fill="url(#hatch-l)" /><path d="M36 92V20c0-8 88-8 88 0v72M20 92h120" /><path d="M58 92c0-22 4-32 14-36-5-4-7-9-7-14-7 0-12-2-12-4 9-1 12-3 14-10 2-6 5-6 8-4 3 2 7 2 10 0 3-2 6-2 8 4 2 7 5 9 14 10 0 2-5 4-12 4 0 5-2 10-7 14 10 4 14 14 14 36Z" fill="currentColor" /></>,
  missing: <><path d="M0 84h160" /><path d="M56 84V34h34v50M56 60h34M56 60 48 84M90 60l8 24" strokeWidth="3" /><path d="M60 38h26v18H60Z" fill="url(#hatch)" /><path d="M46 30c8 0 14-2 16-10 1-5 5-6 8-4s6 2 9 0 7-1 8 4c2 8 8 10 16 10-6 6-50 6-57 0Z" fill="currentColor" /><path d="M118 84V58M132 84V58M112 58h28" strokeWidth="3" /><path d="M120 50h12v8h-12ZM132 52c5 0 5 5 0 5M124 44c-2-4 3-4 1-9" /></>,
  ad: <><path d="M14 40h52v24H14Z" fill="currentColor" /><path d="M66 36h34c6 0 6 7 0 8h36c7 0 7 9 0 9h-34c6 1 6 8 0 8h-4c5 1 4 7-1 7h-6c4 1 3 6-1 6H74l-8-6Z" fill="url(#hatch-l)" /><path d="M66 36h34c6 0 6 7 0 8h36c7 0 7 9 0 9h-34c6 1 6 8 0 8h-4c5 1 4 7-1 7h-6c4 1 3 6-1 6H74l-8-6Z" /><path d="M8 14h144M8 90h144" strokeWidth="4" /></>,
  weather: <><circle cx="62" cy="42" r="20" fill="url(#hatch)" /><circle cx="62" cy="42" r="20" /><path d="M62 8v7M62 69v7M28 42h7M38 18l5 5M86 18l-5 5M38 66l5-5" strokeWidth="3" /><path d="M78 78c-12 0-12-16 0-16 2-14 22-14 26-2 14-4 18 18 4 18Z" fill="url(#hatch-l)" /><path d="M78 78c-12 0-12-16 0-16 2-14 22-14 26-2 14-4 18 18 4 18ZM30 90h100" /></>,
  sunrise: <><path d="M0 74h160" /><path d="M46 74a34 34 0 0 1 68 0Z" fill="url(#hatch)" /><path d="M80 12v18M38 26l12 14M122 26l-12 14M14 54l18 6M146 54l-18 6M0 84h160M20 92h120" strokeWidth="2.4" /></>,
};
const PICK: [RegExp, string][] = [
  [/fire|flame|burn/, 'fire'], [/leak|water|flood/, 'leak'], [/lights?$/, 'dark'], [/medal|hero/, 'medal'],
  [/body|death|crime|dead|kill|murder|knife|tomb|coffin|grave/, 'crime'], [/gun|shot|bullet|duel/, 'gun'], [/bank|vault|gold|heist/, 'bank'], [/thief|theft|steal|burgl|sack|break/, 'theft'],
  [/safe/, 'bank'], [/storm|dust/, 'storm'], [/train|station|freight/, 'train'], [/want|poster|bounty/, 'wanted'], [/dark|black|lamp|lantern/, 'dark'], [/poison|sick|vial|clinic/, 'poison'], [/letter|mail|paper|rumou?r|gossip/, 'letter'],
];
export const cutFor = (illustration: string, tone: string): string => {
  const id = illustration.toLowerCase();
  if (id in CUTS) return id;
  return PICK.find(([re]) => re.test(id))?.[1] ?? (tone === 'bad' ? 'crime' : tone === 'good' ? 'sunrise' : 'quiet');
};
export const Vignette = memo(function Vignette({ illustration, tone }: { illustration: string; tone: string }) {
  return (
    <svg className="vignette" viewBox="0 0 160 100" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <defs>
        <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v4M2 0v4" stroke="currentColor" strokeWidth="1.1" /></pattern>
        <pattern id="hatch-l" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><path d="M0 0v6" stroke="currentColor" strokeWidth=".9" /></pattern>
      </defs>
      {CUTS[cutFor(illustration, tone)]}
    </svg>
  );
});
