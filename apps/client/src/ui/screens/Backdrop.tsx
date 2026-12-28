import { memo } from 'react';

/** Painted mesa sunset: the wallpaper of every menu and what shows while (or if) the 3D stage is not there. */
export const Backdrop = memo(function Backdrop({ time = 'dusk' }: { time?: 'dusk' | 'night' }) {
  return (
    <div className={`backdrop backdrop-${time}`} aria-hidden>
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="bd-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="sky-0" /><stop offset=".45" className="sky-1" /><stop offset=".72" className="sky-2" /><stop offset="1" className="sky-3" />
          </linearGradient>
          <radialGradient id="bd-sun"><stop offset="0" stopColor="#fff2c4" stopOpacity=".95" /><stop offset=".18" stopColor="#ffd98a" stopOpacity=".8" /><stop offset="1" stopColor="#ffb463" stopOpacity="0" /></radialGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#bd-sky)" />
        <circle cx="1080" cy="560" r="420" fill="url(#bd-sun)" className="bd-sun" />
        <g className="bd-clouds">
          <path d="M980 150c40-18 90-8 120-16s90-16 130 2 90 6 120 14H980Z" />
          <path d="M620 300c50-14 90-6 130-12s70-14 110 0 70 4 100 12H620ZM1290 330c40-14 60-4 100-10s70-8 110 10h-210Z" />
        </g>
        <path className="mesa-far" d="M0 640V560l90-8 14-70h120l22 64 100 18 40-130h70l10-44h96l16 60 60 14 26 108 140 20 60-30 120 4 30-110h64l12-60h130l20 74 56 12 30 96 150 16 44-78h160l40 86v50Z" />
        <path className="mesa-mid" d="M0 740V640l130 14 40-120h50l14-44h110l24 58 46 12 34 106 250 34 190-24 130 10 60-140h44l8-36h150l28 66 60 10 40 104 192 20v36Z" />
        <g className="town-line">
          <path d="M0 900V760h60v-36h20v-14h90v14h20v36h50v-60l36-34 36 34v60h44v-22h110v-40h16l10-16h70l10 16h16v40h60v22h90v-90h8v-34l22-56 22 56v34h8v90h70v-30h130v30h330v-24h40v-46h14v-18h110v18h14v46h40v24h54v-60h100v60h68v140Z" />
          <path d="M1246 620v-54l30-18 30 18v54ZM1240 618h72v9h-72ZM1250 626h9l-9 150h-9ZM1293 626h9l9 150h-9ZM1272 626h8v150h-8ZM1246 676l58 46-4 6-58-46ZM1304 676l-58 46 4 6 58-46Z" />
          <path className="lit" d="M96 742h14v18H96zM130 742h14v18h-14zM262 716h20v18h-20zM410 742h14v16h-14zM452 742h14v16h-14zM500 742h14v16h-14zM762 690h12v24h-12zM888 744h14v16h-14zM930 744h14v16h-14zM1412 740h14v18h-14zM1446 740h14v18h-14z" />
        </g>
        <path className="ground" d="M0 900V790c260-26 420-20 640-6s480 20 960-18v134Z" />
        <g className="cacti">
          <path d="M210 860V720a14 14 0 0 1 28 0v44h16v-30a11 11 0 0 1 22 0v38a16 16 0 0 1-16 16h-22v72ZM210 800h-18a16 16 0 0 1-16-16v-26a11 11 0 0 1 22 0v18h12ZM1420 880V776a11 11 0 0 1 22 0v28h12v-20a8 8 0 0 1 16 0v26a12 12 0 0 1-12 12h-16v58Z" />
        </g>
      </svg>
      <span className="bd-dust" />
      <span className="bd-vignette" />
    </div>
  );
});
