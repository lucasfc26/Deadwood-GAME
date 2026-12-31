import { PERSON, type Appearance } from '@deadwood/shared';

// What both renderers agree on. Nothing here may load either of them.

/** Height at which guns are held, in world units. */
export const GUN_Z = 0.55 * PERSON;

/** Tiles per second at which the feet of each clip do not slide. */
export const WALK_CLIP = 3.75 * PERSON;
export const CARRY_CLIP = 3.1 * PERSON;
/** Tiles between two footsteps. */
export const PACE = 1.05 * PERSON;

/** `ActorView.carrying` -> effect frame. Unknown items look like a sack. */
export const HELD: Record<string, 'bucket' | 'sack' | 'letter' | 'crate' | 'bottle' | 'bundle' | 'flowers'> = {
  bucket: 'bucket', body: 'bundle', letter: 'letter', parcel: 'crate', sack: 'sack', flowers: 'flowers', bottle: 'bottle',
};

/** Every silhouette wears this, whoever it is: the shape must not hint at a hat or a body type. */
export const STRANGER: Appearance = {
  body: 'average', skin: 3, hairColor: 0, hair: 'short', beard: 'none', face: 'friendly',
  hat: 'hat_cattleman', shirt: 'shirt_plain', coat: 'coat_duster', pants: 'pants_brown', boots: 'boots_brown',
  bandana: 'bandana_none', glasses: 'glasses_none', accessory: 'accessory_none',
};
