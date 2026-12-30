import type { LiveItem } from '../../contracts';
import { Builder } from '../geometry/builder';
import { bottle, brass, cloth, coat, crate, flower, hoop, iron, leather, paint, sackBody, staves, wood } from '../props/kit';
import type * as THREE from 'three';

/** Things that people hold and leave lying about, too small for the furniture catalogue. Origin at the grip, front towards +z. */
export function buildItem(kind: LiveItem): THREE.InstancedBufferGeometry {
  const b = new Builder(false, 77);
  switch (kind) {
    case 'bucket': staves(b, (t) => 0.1 + 0.03 * t, 0.24, 12, wood(0x9a7048)); for (const y of [0.05, 0.19]) hoop(b, y, 0.128, 0.022, iron()); b.box(0, 0.19, 0, 0.21, 0.01, 0.21, paint(0x6fa3c4, 0.8, 0.8)); b.rod([-0.12, 0.23, 0], [0, 0.36, 0], 0.008, 0.008, 6, iron()); b.rod([0.12, 0.23, 0], [0, 0.36, 0], 0.008, 0.008, 6, iron()); break;
    case 'sack': sackBody(b, 0, 0, 0, 0.15, 0.32, 0xc9ae82); break;
    case 'letter': b.box(0, 0.1, 0, 0.2, 0.13, 0.008, paint(0xf3e6c9, 0.05)); b.box(0, 0.1, 0.006, 0.03, 0.03, 0.006, paint(0xa8322a)); break;
    case 'crate': crate(b, 0.36, 0.26, 0.28, 0xb08655); break;
    case 'bottle': bottle(b, 0, 0, 0, 0.26, 0x7a4a22, 0.036); break;
    case 'bundle': b.at(0, 0.12, 0, () => { b.ball(0, 0, 0, 0.62, 0.17, 0.2, cloth(0xd8ccb4), 16); for (const x of [-0.38, 0, 0.36]) b.box(x, 0, 0, 0.04, 0.36, 0.42, leather()); }); break;
    case 'flowers': for (let i = 0; i < 6; i++) flower(b, Math.cos(i) * 0.05, 0, Math.sin(i) * 0.05, 0.24 + (i % 3) * 0.03, [0xe2574c, 0xf0c34e, 0xe9e2f0][i % 3] as number); break;
    case 'revolver':
      b.rod([0, 0.035, 0.02], [0, 0.035, 0.24], 0.013, 0.011, 8, iron(0x5c5f66)); b.rod([0, 0.027, -0.045], [0, 0.027, 0.03], 0.027, 0.027, 10, iron(0x70747c)); b.box(0, 0.02, -0.01, 0.022, 0.05, 0.12, iron(0x4c4f55), { bevel: 0.006 });
      b.box(0, 0.052, 0.23, 0.005, 0.014, 0.012, brass); b.at(0, -0.035, -0.07, () => b.box(0, 0, 0, 0.026, 0.12, 0.04, coat(0x6b3d22), { bevel: 0.01 }), 0, 22); b.box(0, 0.06, -0.075, 0.01, 0.025, 0.02, iron(0x4c4f55)); break;
    case 'trap': case 'trapShut': {
      const s = iron(0x6a6258), shut = kind === 'trapShut';
      b.box(0, 0.02, 0, 0.12, 0.02, 0.12, s); for (const k of [1, -1]) b.at(0, 0.02, 0, () => { for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI, x = Math.cos(a) * 0.24, z = Math.sin(a) * 0.24; if (i < 8) { const c = ((i + 1) / 8) * Math.PI; b.rod([x, 0, z], [Math.cos(c) * 0.24, 0, Math.sin(c) * 0.24], 0.014, 0.014, 6, s); } b.rod([x, 0, z], [x, 0.07, z], 0.014, 0.002, 5, s); } }, k > 0 ? 0 : 180, shut ? -72 : 0);
    }
  }
  return b.build();
}
