import type Phaser from 'phaser';
import { ANIMS, type AnimId, type Appearance, type Facing } from '@deadwood/shared';
import type { ArtBaker, CharacterSheet } from '../../contracts';
import { AtlasTextures, type Region } from '../gfx/sprite';

interface Clip {
  /** facing -> frames */
  frames: { region: Region; flip: boolean }[][];
  fps: number;
  loop: boolean;
}

/** A character sheet resolved into direct lookups, so that animating allocates nothing. */
export class Skin {
  private readonly clips = new Map<AnimId, Clip>();
  readonly heightPx: number;

  constructor(sheet: CharacterSheet, private readonly textures: AtlasTextures) {
    this.heightPx = sheet.heightPx;
    for (const anim of ANIMS) {
      const def = sheet.anims[anim];
      if (!def) continue;
      const frames: Clip['frames'] = [];
      for (let facing = 0; facing < 8; facing++) {
        const row: { region: Region; flip: boolean }[] = [];
        for (let i = 0; i < Math.max(1, def.frames); i++) {
          const f = sheet.frame(anim, facing as Facing, i);
          const region = textures.region(f.key);
          if (region) row.push({ region, flip: f.mirrored });
        }
        frames.push(row);
      }
      this.clips.set(anim, { frames, fps: def.fps, loop: def.loop });
    }
  }

  frame(anim: AnimId, facing: Facing, seconds: number): { region: Region; flip: boolean } | null {
    const clip = this.clips.get(anim) ?? this.clips.get('idle');
    const row = clip?.frames[facing];
    if (!clip || !row || row.length === 0) return null;
    const i = Math.floor(seconds * clip.fps);
    return row[clip.loop ? i % row.length : Math.min(i, row.length - 1)] ?? null;
  }
  duration(anim: AnimId): number {
    const clip = this.clips.get(anim);
    return clip ? (clip.frames[0]?.length ?? 1) / clip.fps : 1;
  }
  destroy(): void {
    this.textures.destroy();
  }
}

/** Every silhouette wears this, whoever it is: the shape must not hint at a hat or a body type. */
const STRANGER: Appearance = {
  body: 'average', skin: 3, hairColor: 0, hair: 'short', beard: 'none', face: 'friendly',
  hat: 'hat_cattleman', shirt: 'shirt_plain', coat: 'coat_duster', pants: 'pants_brown', boots: 'boots_brown',
  bandana: 'bandana_none', glasses: 'glasses_none', accessory: 'accessory_none',
};

/** Only what is drawn on the body: effects, victories and horses do not need a sheet of their own. */
const keyOf = (look: Appearance): string => JSON.stringify({ ...look, effect: undefined, victory: undefined, horse: undefined });

/** Bakes each distinct look once and keeps it across reconnections. */
export class Wardrobe {
  private readonly skins = new Map<string, Skin>();

  constructor(private readonly game: Phaser.Game, private readonly art: ArtBaker, private readonly pause: () => Promise<void>) {}

  async load(looks: readonly Appearance[], alive: () => boolean, onProgress: (fraction: number) => void): Promise<void> {
    const wanted = new Map<string, Appearance>();
    for (const look of [STRANGER, ...looks]) wanted.set(keyOf(look), look);
    for (const [key, skin] of this.skins) {
      if (wanted.has(key)) continue;
      skin.destroy();
      this.skins.delete(key);
    }
    let done = 0;
    for (const [key, look] of wanted) {
      if (!this.skins.has(key)) {
        const sheet = await this.art.bakeCharacter(look);
        if (!alive()) return;
        const textures = new AtlasTextures(this.game, sheet);
        for (let i = 0; i < textures.pageCount; i++) {
          textures.uploadPage(i);
          await this.pause();
          if (!alive()) {
            textures.destroy();
            return;
          }
        }
        this.skins.set(key, new Skin(sheet, textures));
        textures.releasePages();
      }
      onProgress(++done / wanted.size);
    }
  }

  of(look: Appearance): Skin | null {
    return this.skins.get(keyOf(look)) ?? null;
  }
  get stranger(): Skin | null {
    return this.of(STRANGER);
  }
  destroy(): void {
    for (const s of this.skins.values()) s.destroy();
    this.skins.clear();
  }
}
