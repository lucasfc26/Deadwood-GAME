import type { Appearance } from '@deadwood/shared';
import { COSMETICS_BY_ID, type CosmeticDef } from '@deadwood/game-data';
import { Builder, hashString, surf } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { hexToNum, shade } from '../materials/palette';
import { makeRest, type Rest } from '../rig/skeleton';
import { Torso, buildBoots, buildLegs, buildSkirt, cloth, leatherOf } from './body';
import { buildAccessory, buildBandana, buildCoat, buildGlasses, buildShirtAndArms, type Wear } from './garments';
import { buildHat, hatCovers } from './hats';
import { buildHair, buildHead, headShape } from './head';

export interface CharacterModel { builder: Builder; rest: Rest; hasHat: boolean }

const wornBy = (a: Appearance): Wear => {
  const g = (id: string): CosmeticDef | undefined => COSMETICS_BY_ID.get(id);
  return { hat: g(a.hat), shirt: g(a.shirt), coat: g(a.coat), pants: g(a.pants), boots: g(a.boots), bandana: g(a.bandana), glasses: g(a.glasses), accessory: g(a.accessory) };
};
const colour = (d: CosmeticDef | undefined, i: number, f: number): number => { const h = d?.colors[i]; return h ? hexToNum(h) : f; };

/** Assembles the whole outfit into a single skinned mesh. */
export function buildCharacter(a: Appearance): CharacterModel {
  const wear = wornBy(a), rest = makeRest(a.body);
  const b = new Builder(true, hashString(JSON.stringify(a)) % 9973);
  const h = headShape(a, rest), torso = new Torso(rest);
  const p = wear.pants, pc = colour(p, 0, 0x5b4030);
  const pants = cloth(pc, p?.shape === 'striped' ? TEX.pinstripe : TEX.cloth);
  if (p?.shape === 'skirt') {
    buildLegs(b, rest, cloth(shade(colour(p, 1, 0xe8d8b8), 0.8)));
    buildSkirt(b, rest, cloth(pc), cloth(colour(p, 1, 0xe8d8b8)));
  } else if (p?.shape === 'chaps') buildLegs(b, rest, pants, { chaps: leatherOf(colour(p, 1, 0xa87443)), fringe: leatherOf(shade(colour(p, 1, 0xa87443), 0.75)) });
  else buildLegs(b, rest, pants);
  const bt = wear.boots, snake = bt?.id === 'boots_snake';
  buildBoots(b, rest, leatherOf(colour(bt, 0, 0x4a2f1f), snake ? TEX.scales : TEX.leather), snake ? colour(bt, 1, 0x29231f) : null, bt?.shape === 'spurs');
  buildShirtAndArms(b, wear, a, rest, h.skin, torso);
  buildCoat(b, wear, rest, torso);
  buildAccessory(b, wear, rest, torso);
  buildBandana(b, wear, rest, torso);
  buildHead(b, a, rest, h);
  const hat = hatCovers(wear.hat?.shape ?? 'none');
  buildHair(b, a, rest, h, hat);
  buildGlasses(b, wear, a, rest, h);
  buildHat(b, wear.hat, rest);
  void surf;
  return { builder: b, rest, hasHat: hat };
}
