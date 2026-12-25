/**
 * Enum for Asset Keys (Textures, Audio, etc.)
 * Phaser resource cache ke string keys.
 */
export enum AssetKeys {
  // Characters (placeholder — will be removed once all sprites are loaded)
  PLAYER = "PLAYER",
  SKELETON = "SKELETON",
  SLIME = "SLIME",
  GOBLIN = "GOBLIN",

  // === Warrior Sprite Keys (used as spritesheet texture keys in Phaser cache) ===
  WARRIOR_IDLE = "warrior-idle",
  WARRIOR_IDLE_WITH_SHIELD = "warrior-idle-with-shield",
  WARRIOR_RUN = "warrior-run",
  WARRIOR_RUN_WITH_SHIELD = "warrior-run-with-shield",
  WARRIOR_ATTACK = "warrior-attack", // FSM ke liye standardized key
  WARRIOR_ATTACK_WITH_SHIELD = "warrior-attack-with-shield",
  WARRIOR_ATTACK2 = "warrior-attack2",
  WARRIOR_ATTACK2_WITH_SHIELD = "warrior-attack2-with-shield",
  WARRIOR_GUARD = "warrior-defend",

  // === Gnome Sprite Keys ===
  GNOME_IDLE = "gnome-idle",
  GNOME_RUN = "gnome-run", // File hai Gnome_Walk par FSM "run" expect karta hai
  GNOME_ATTACK = "gnome-attack",

  // === Skull Sprite Keys ===
  SKULL_IDLE = "skull-idle",
  SKULL_RUN = "skull-run", // File hai Skull_Walk par FSM "run" expect karta hai
  SKULL_ATTACK = "skull-attack",
  SKULL_GUARD = "skull-defend",

  // === Spider Sprite Keys ===
  SPIDER_IDLE = "spider-idle",
  SPIDER_RUN = "spider-run",
  SPIDER_ATTACK = "spider-attack",

  // === Troll Sprite Keys ===
  TROLL_IDLE = "troll-idle",
  TROLL_RUN = "troll-run", // File hai Troll_Walk par FSM "run" expect karta hai
  TROLL_ATTACK = "troll-attack",

  // === Bomb Fish Sprite Keys ===
  BOMBFISH_IDLE = "bombfish-idle",
  BOMBFISH_RUN = "bombfish-run", // File hai Troll_Walk par FSM "run" expect karta hai
  BOMBFISH_ATTACK = "bombfish-attack",

  // === New Enemy Roster ===
  LANCER_IDLE = "lancer-idle",
  LANCER_RUN = "lancer-run",
  LANCER_ATTACK = "lancer-attack",
  HARPOON_FISH_IDLE = "harpoonfish-idle",
  HARPOON_FISH_RUN = "harpoonfish-run",
  HARPOON_FISH_ATTACK = "harpoonfish-attack",
  HARPOON_PROJECTILE = "harpoon-projectile",
  DYNAMITE = "dynamite",
  SHAMAN_PROJECTILE = "shaman-projectile",
  SLINGER_STONE = "slinger-stone",
  GNOLL_BONE = "gnoll-bone",

  // Tilesets
  DUNGEON_TILES = "DUNGEON_TILES",

  // UI
  HEART_FULL = "HEART_FULL",
  HEART_HALF = "HEART_HALF",
  HEART_EMPTY = "HEART_EMPTY",
  GOLD_ICON = "GOLD_ICON",

  // Pickups
  SHIELD_PICKUP = "shield-pickup",
  GOLD_COIN = "gold-coin",
  MEAT_PICKUP = "meat-pickup",
  SPAWN_WOOD = "spawn-wood",

  // Effects
  SLASH_EFFECT = "SLASH_EFFECT",
  HIT_EFFECT = "HIT_EFFECT",
  BOMB_SPIN = "bomb-spin",
  BOMB_FUSE = "bomb-fuse",
  EXPLOSION = "explosion1",
  BARREL_EXPLOSION = "barrel-explosion",
  SPLASH_EFFECT = "splash-effect",
  DEAD_IN = "dead-in",
  DEAD_OUT = "dead-out",

  // Audio
  BGM_DUNGEON = "BGM_DUNGEON",
  SFX_SWORD = "SFX_SWORD",
  SFX_HIT = "SFX_HIT",
  SFX_PICKUP = "SFX_PICKUP",
  SFX_DEATH = "SFX_DEATH",
}

// =============================================
// 🎬 Animation Asset Registry
// =============================================
// Yahan saare spritesheets define hote hain with their loading info + animation config.
// PreloadScene isse read karke load.spritesheet() call karta hai
// AnimationConfig isse read karke scene.anims.create() call karta hai
//
// KEY RULE: Animation keys FSM pattern follow karein:
//   ${animPrefix}-idle, ${animPrefix}-run, ${animPrefix}-attack, ${animPrefix}-hurt
//
// Agar koi sprite file ka naam alag hai (e.g. "Gnome_Walk.png"),
// toh bhi key "gnome-run" hona chahiye taaki FSM ke saath match kare.

interface AnimationAsset {
  path: string;
  frameWidth: number;
  frameHeight: number;
  frameRate: number;
  start: number;
  end: number;
  repeat: -1 | 0;
  /** Reuse another animation's texture for multi-row sprite sheets. */
  textureKey?: string;
}

const enemies = "assets/characters/Enemies";
const structures = "assets/tilesets/structures";

function sheet(
  path: string,
  size: number,
  frames: number,
  frameRate: number,
  repeat: -1 | 0,
): AnimationAsset {
  return {
    path,
    frameWidth: size,
    frameHeight: size,
    frameRate,
    start: 0,
    end: frames - 1,
    repeat,
  };
}

function enemyAnimations(
  name: string,
  size: number,
  idle: number,
  run: number,
  attack: number,
  movement = "Run",
) {
  const prefix = name.toLowerCase().replaceAll(" ", "");
  const path = `${enemies}/${name}/${name}_`;
  return {
    [`${prefix}-idle`]: sheet(`${path}Idle.png`, size, idle, 8, -1),
    [`${prefix}-run`]: sheet(`${path}${movement}.png`, size, run, 10, -1),
    [`${prefix}-attack`]: sheet(`${path}Attack.png`, size, attack, 10, 0),
  };
}

function enemyRows(
  name: string,
  size: number,
  idleFrames: number,
  [runStart, runEnd]: [number, number],
  [attackStart, attackEnd]: [number, number],
): Record<string, AnimationAsset> {
  const prefix = name.toLowerCase();
  const textureKey = `${prefix}-idle`;
  const idle = sheet(`${enemies}/${name}/Red/${name}_Red.png`, size, idleFrames, 8, -1);
  const row = { ...idle, textureKey, frameRate: 10 };
  return {
    [textureKey]: idle,
    [`${prefix}-run`]: { ...row, start: runStart, end: runEnd },
    [`${prefix}-attack`]: { ...row, start: attackStart, end: attackEnd, repeat: 0 },
  };
}

export const AnimationAssets: Record<string, AnimationAsset> = {
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [
    `tree-${n}`,
    {
      ...sheet(`${structures}/Trees/Tree${n}.png`, 192, n === 5 ? 4 : 8, 6, -1),
      frameHeight: n <= 2 ? 256 : 192,
    },
  ])),
  ...Object.fromEntries([1, 2, 3, 4].map((n) => [
    `bush-${n}`,
    sheet(`${structures}/Bushes/Bushe${n}.png`, 128, 8, 6, -1),
  ])),
  [AssetKeys.SPAWN_WOOD]: sheet("assets/Particle FX/spawn_wood.png", 128, 7, 10, 0),

  // ─── Warrior (Player) ───
  [AssetKeys.WARRIOR_IDLE_WITH_SHIELD]: {
    path: "assets/characters/Player/Warrior/Warrior_Idle.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 7,
    repeat: -1,
  },
  [AssetKeys.WARRIOR_IDLE]: {
    path: "assets/characters/Player/Warrior/Warrior_Idle_Without_Shield.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 7,
    repeat: -1,
  },
  [AssetKeys.WARRIOR_RUN_WITH_SHIELD]: {
    path: "assets/characters/Player/Warrior/Warrior_Run.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 5,
    repeat: -1,
  },
  [AssetKeys.WARRIOR_RUN]: {
    path: "assets/characters/Player/Warrior/Warrior_Run_Without_Shield.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 5,
    repeat: -1,
  },
  [AssetKeys.WARRIOR_ATTACK_WITH_SHIELD]: {
    path: "assets/characters/Player/Warrior/Warrior_Attack1.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 12, // Attack fast feel kare
    start: 0,
    end: 3,
    repeat: 0, // Attack sirf ek baar chale, phir idle mein jaaye
  },
  [AssetKeys.WARRIOR_ATTACK]: {
    path: "assets/characters/Player/Warrior/Warrio_Attack1_Without_Shield.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 12, // Attack fast feel kare
    start: 0,
    end: 3,
    repeat: 0, // Attack sirf ek baar chale, phir idle mein jaaye
  },
  [AssetKeys.WARRIOR_ATTACK2_WITH_SHIELD]: {
    path: "assets/characters/Player/Warrior/Warrior_Attack2.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 12,
    start: 0,
    end: 3,
    repeat: 0,
  },
  [AssetKeys.WARRIOR_ATTACK2]: {
    path: "assets/characters/Player/Warrior/Warrior_Attack2_Without_Shield.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 12,
    start: 0,
    end: 3,
    repeat: 0,
  },
  [AssetKeys.WARRIOR_GUARD]: {
    path: "assets/characters/Player/Warrior/Warrior_Guard.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 5,
    repeat: -1,
  },

  // Enemy sheets: name, frame size, idle/run/attack frame counts.
  ...enemyAnimations("Bat", 192, 6, 4, 7),
  ...enemyAnimations("Bear", 256, 8, 5, 9),
  ...enemyAnimations("Bee", 192, 8, 4, 11),
  ...enemyAnimations("Gnoll", 192, 6, 8, 8),
  ...enemyAnimations("Imp", 192, 12, 6, 12),
  ...enemyAnimations("Lizard", 192, 7, 6, 9),
  ...enemyAnimations("Minotaur", 320, 16, 8, 12, "Walk"),
  ...enemyAnimations("Panda", 256, 10, 6, 13),
  ...enemyAnimations("PigRider", 256, 8, 4, 7),
  ...enemyAnimations("Shaman", 192, 8, 4, 10),
  ...enemyAnimations("Slinger", 192, 10, 6, 9),
  ...enemyAnimations("Torch Goblin", 192, 8, 6, 8),
  ...enemyAnimations("Thief", 192, 6, 6, 6),
  ...enemyAnimations("Turtle", 320, 10, 7, 10, "Walk"),
  "minotaur-defend": sheet(`${enemies}/Minotaur/Minotaur_Guard.png`, 320, 11, 10, 0),
  "panda-defend": sheet(`${enemies}/Panda/Panda_Guard.png`, 256, 8, 10, 0),
  "turtle-defend": sheet(`${enemies}/Turtle/Turtle_Guard_In.png`, 320, 6, 10, 0),

  // Packed sheets have empty cells between rows. Ranges are inclusive.
  ...enemyRows("Barrel", 128, 1, [6, 12], [30, 32]),
  ...enemyRows("TNT", 192, 6, [7, 12], [14, 20]),
  ...enemyRows("Torch", 192, 7, [7, 12], [14, 19]),
  [AssetKeys.DYNAMITE]: sheet(`${enemies}/TNT/Dynamite/Dynamite.png`, 64, 6, 12, -1),
  [AssetKeys.SHAMAN_PROJECTILE]: sheet(`${enemies}/Shaman/Shaman_Projectile.png`, 128, 3, 12, -1),
  [AssetKeys.SLINGER_STONE]: sheet("assets/Particle FX/stone_spin.png", 128, 4, 12, -1),
  [AssetKeys.GNOLL_BONE]: sheet("assets/Particle FX/bone.png", 64, 4, 12, -1),
  [AssetKeys.BARREL_EXPLOSION]: sheet("assets/Particle FX/Explosion_02.png", 192, 10, 16, 0),

  // ─── Skull (used by Skeleton enemy) ───
  [AssetKeys.SKULL_IDLE]: {
    path: "assets/characters/Enemies/Skull/Skull_Idle.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 7,
    repeat: -1,
  },
  [AssetKeys.SKULL_RUN]: {
    path: "assets/characters/Enemies/Skull/Skull_Run.png", // File naam Run hai, key bhi "run"
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 5,
    repeat: -1,
  },
  [AssetKeys.SKULL_ATTACK]: {
    path: "assets/characters/Enemies/Skull/Skull_Attack.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 10,
    start: 0,
    end: 6,
    repeat: 0,
  },
  [AssetKeys.SKULL_GUARD]: {
    path: "assets/characters/Enemies/Skull/Skull_Guard.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 10,
    start: 0,
    end: 6,
    repeat: 0,
  },
  // ─── Gnome (used by GNOME enemy) ───
  [AssetKeys.GNOME_IDLE]: {
    path: "assets/characters/Enemies/Gnome/Gnome_Idle.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 7,
    repeat: -1,
  },
  [AssetKeys.GNOME_RUN]: {
    path: "assets/characters/Enemies/Gnome/Gnome_Run.png", // File naam Run hai, key bhi "run"
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 5,
    repeat: -1,
  },
  [AssetKeys.GNOME_ATTACK]: {
    path: "assets/characters/Enemies/Gnome/Gnome_Attack.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 10,
    start: 0,
    end: 5,
    repeat: 0,
  },

  // ─── Spider (used by Slime enemy) ───
  [AssetKeys.SPIDER_IDLE]: {
    path: "assets/characters/Enemies/Spider/Spider_Idle.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 7,
    repeat: -1,
  },
  [AssetKeys.SPIDER_RUN]: {
    path: "assets/characters/Enemies/Spider/Spider_Run.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 4,
    repeat: -1,
  },
  [AssetKeys.SPIDER_ATTACK]: {
    path: "assets/characters/Enemies/Spider/Spider_Attack.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 10,
    start: 0,
    end: 7,
    repeat: 0,
  },

  // ─── Troll (used by Goblin enemy / future Boss) ───
  [AssetKeys.TROLL_IDLE]: {
    path: "assets/characters/Enemies/Troll/Troll_Idle.png",
    frameWidth: 384,
    frameHeight: 384,
    frameRate: 8,
    start: 0,
    end: 11,
    repeat: -1,
  },
  [AssetKeys.TROLL_RUN]: {
    path: "assets/characters/Enemies/Troll/Troll_Walk.png", // Walk file par "run" key
    frameWidth: 384,
    frameHeight: 384,
    frameRate: 8,
    start: 0,
    end: 9,
    repeat: -1,
  },
  [AssetKeys.TROLL_ATTACK]: {
    path: "assets/characters/Enemies/Troll/Troll_Attack.png",
    frameWidth: 384,
    frameHeight: 384,
    frameRate: 10,
    start: 0,
    end: 5,
    repeat: 0,
  },
  [AssetKeys.BOMBFISH_IDLE]: {
    path: "assets/characters/Enemies/Bomb Fish/Bomb Fish_Idle.png",
    frameWidth: 192,
    frameHeight: 192,
    start: 0,
    end: 7,
    frameRate: 10,
    repeat: -1,
  },
  [AssetKeys.BOMBFISH_RUN]: {
    path: "assets/characters/Enemies/Bomb Fish/Bomb Fish_Run.png",
    frameWidth: 192,
    frameHeight: 192,
    start: 0,
    end: 5,
    frameRate: 10,
    repeat: -1,
  },
  [AssetKeys.BOMBFISH_ATTACK]: {
    path: "assets/characters/Enemies/Bomb Fish/Bomb Fish_Shoot.png",
    frameWidth: 192,
    frameHeight: 192,
    start: 0,
    end: 6,
    frameRate: 10,
    repeat: 0,
  },
  [AssetKeys.LANCER_IDLE]: {
    path: "assets/characters/Enemies/Lancer/Lancer_Idle.png",
    frameWidth: 256,
    frameHeight: 256,
    frameRate: 8,
    start: 0,
    end: 6,
    repeat: -1,
  },
  [AssetKeys.LANCER_RUN]: {
    path: "assets/characters/Enemies/Lancer/Lancer_Run.png",
    frameWidth: 256,
    frameHeight: 256,
    frameRate: 10,
    start: 0,
    end: 5,
    repeat: -1,
  },
  [AssetKeys.LANCER_ATTACK]: {
    path: "assets/characters/Enemies/Lancer/Lancer_Attack.png",
    frameWidth: 256,
    frameHeight: 256,
    frameRate: 10,
    start: 0,
    end: 6,
    repeat: 0,
  },
  [AssetKeys.HARPOON_FISH_IDLE]: {
    path: "assets/characters/Enemies/Harpoon Fish/HarpoonFish_Idle.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 8,
    start: 0,
    end: 7,
    repeat: -1,
  },
  [AssetKeys.HARPOON_FISH_RUN]: {
    path: "assets/characters/Enemies/Harpoon Fish/HarpoonFish_Run.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 10,
    start: 0,
    end: 5,
    repeat: -1,
  },
  [AssetKeys.HARPOON_FISH_ATTACK]: {
    path: "assets/characters/Enemies/Harpoon Fish/HarpoonFish_Throw.png",
    frameWidth: 192,
    frameHeight: 192,
    frameRate: 10,
    start: 0,
    end: 7,
    repeat: 0,
  },
  [AssetKeys.HARPOON_PROJECTILE]: {
    path: "assets/characters/Enemies/Harpoon Fish/Harpoon.png",
    frameWidth: 64,
    frameHeight: 64,
    frameRate: 12,
    start: 0,
    end: 0,
    repeat: -1,
  },
  [AssetKeys.BOMB_SPIN]: {
    path: "assets/characters/Enemies/Bomb/Bomb_Spinning.png",
    frameWidth: 128,
    frameHeight: 128,
    start: 0,
    end: 3,
    frameRate: 12,
    repeat: -1,
  },
  [AssetKeys.BOMB_FUSE]: {
    path: "assets/characters/Enemies/Bomb/Bomb_FuseLit.png",
    frameWidth: 128,
    frameHeight: 128,
    start: 0,
    end: 3,
    frameRate: 12,
    repeat: -1,
  },
  [AssetKeys.EXPLOSION]: {
    path: "assets/Particle FX/Explosion_01.png",
    frameWidth: 192,
    frameHeight: 192,
    start: 0,
    end: 7,
    frameRate: 16,
    repeat: 0,
  },
  [AssetKeys.SPLASH_EFFECT]: {
    path: "assets/Particle FX/Water Splash.png",
    frameWidth: 192,
    frameHeight: 192,
    start: 0,
    end: 8,
    frameRate: 16,
    repeat: 0,
  },
  [AssetKeys.DEAD_IN]: {
    path: "assets/Particle FX/dead_in.png",
    frameWidth: 128,
    frameHeight: 128,
    start: 0,
    end: 6,
    frameRate: 16,
    repeat: 0,
  },
  [AssetKeys.DEAD_OUT]: {
    path: "assets/Particle FX/dead_out.png",
    frameWidth: 128,
    frameHeight: 128,
    start: 0,
    end: 6,
    frameRate: 16,
    repeat: 0,
  },
  [AssetKeys.GOLD_COIN]: {
    path: "assets/Particle FX/spawn_gold.png",
    frameWidth: 128,
    frameHeight: 128,
    start: 0,
    end: 6,
    frameRate: 16,
    repeat: 0,
  },
  [AssetKeys.MEAT_PICKUP]: {
    path: "assets/Particle FX/spawn_meat.png",
    frameWidth: 128,
    frameHeight: 128,
    start: 0,
    end: 6,
    frameRate: 16,
    repeat: 0,
  },
  [AssetKeys.SHIELD_PICKUP]: {
    path: "assets/tilesets/Shield_Floating.png",
    frameWidth: 64,
    frameHeight: 64,
    start: 0,
    end: 8,
    frameRate: 16,
    repeat: -1,
  },
};

// =============================================
// 🗺️ Tileset Image Registry
// =============================================
// PreloadScene isse loop karke this.load.image() call karta hai
// Har entry ka key Tiled editor mein tileset ka naam match karna chahiye

export interface TilesetImageEntry {
  key: string; // Phaser cache key (Tiled tileset naam match karna chahiye)
  path: string; // public/ folder ke relative path
}

export const BANNER_FRAMES = 64;

export const AVATARS = Array.from({ length: 28 }, (_, i) => {
  const id = i + 1;
  const n = String(id).padStart(2, "0");

  return {
    id,
    key: `avatar_${n}`,
    path: `assets/UI Elements/Human Avatars/Avatars_${n}.png`,
  };
});

export const TILESET_IMAGES: TilesetImageEntry[] = [
  ...[1, 2, 3, 4, 5].map((n) => ({
    key: `stump-${n}`,
    path: `${structures}/Trees/Stump${n}.png`,
  })),
  ...[1, 2, 3, 4].map((n) => ({
    key: `rock-${n}`,
    path: `${structures}/Rocks/Rock${n}.png`,
  })),
  // ─── Terrain / Ground Tilesets ───
  { key: "Shadow", path: "assets/tilesets/Shadow.png" },
  { key: "Tilemap_color1", path: "assets/tilesets/Tilemap_color1.png" },
  { key: "Tilemap_color2", path: "assets/tilesets/Tilemap_color2.png" },
  { key: "Tilemap_color3", path: "assets/tilesets/Tilemap_color3.png" },
  { key: "Tilemap_color4", path: "assets/tilesets/Tilemap_color4.png" },
  { key: "Tilemap_color5", path: "assets/tilesets/Tilemap_color5.png" },
  { key: "Tilemap_color6", path: "assets/tilesets/Tilemap_color6.png" },
  { key: "Tilemap_color7", path: "assets/tilesets/Tilemap_color7.png" },
  { key: "Tilemap_Elevation", path: "assets/tilesets/Tilemap_Elevation.png" },
  { key: "Tilemap_Flat", path: "assets/tilesets/Tilemap_Flat.png" },
  { key: "Tilemap_zindex", path: "assets/tilesets/Tilemap_zindex.png" },

  // ─── Water Tilesets ───
  {
    key: "Water Background color",
    path: "assets/tilesets/Water Background color.png",
  },
  {
    key: "Water background Color2",
    path: "assets/tilesets/Water Background color2.png",
  },
  { key: "Water Foam1", path: "assets/tilesets/Water Foam1.png" },
  { key: "Water Foam2", path: "assets/tilesets/Water Foam2.png" },
  { key: "Water_Rocks_01", path: "assets/tilesets/Water_Rocks_01.png" },
  { key: "Water_Rocks_02", path: "assets/tilesets/Water_Rocks_02.png" },
  { key: "Water_Rocks_03", path: "assets/tilesets/Water_Rocks_03.png" },
  { key: "Water_Rocks_04", path: "assets/tilesets/Water_Rocks_04.png" },
  { key: "Water_Rocks_05", path: "assets/tilesets/Water_Rocks_05.png" },
  { key: "Water_Rocks_06", path: "assets/tilesets/Water_Rocks_06.png" },
  { key: "Water_Rocks_07", path: "assets/tilesets/Water_Rocks_07.png" },
  { key: "Water_Rocks_08", path: "assets/tilesets/Water_Rocks_08.png" },

  // ─── Structure Tilesets ───
  { key: "Bridge_All", path: "assets/tilesets/structures/Bridge_All.png" },

  // ─── UI Elements ───
  { key: "Banner", path: "assets/UI Elements/Banners/Banner.png" },
  {
    key: "Carved_9Slides",
    path: "assets/UI Elements/Banners/Carved_9Slides.png",
  },
  {
    key: "woodTable",
    path: "assets/UI Elements/Banners/WoodTable.png",
  },
  {
    key: "WoodTable_sum",
    path: "assets/UI Elements/Banners/WoodTable_sum.png",
  },
  {
    key: "SpecialPaper_sum",
    path: "assets/UI Elements/Banners/SpecialPaper_sum.png",
  },
  {
    key: "Ribbon_Blue_3Slides",
    path: "assets/UI Elements/Ribbons/Ribbon_Blue_3Slides.png",
  },
  {
    key: "Button_Blue_3Slides",
    path: "assets/UI Elements/Buttons/Button_Blue_3Slides.png",
  },
  {
    key: "Button_Blue",
    path: "assets/UI Elements/Buttons/Button_Blue.png",
  },
  {
    key: "Button_Blue_3Slides_Pressed",
    path: "assets/UI Elements/Buttons/Button_Blue_3Slides_Pressed.png",
  },
  {
    key: "Button_Disable_3Slides",
    path: "assets/UI Elements/Buttons/Button_Disable_3Slides.png",
  },
  {
    key: "Button_Hover_3Slides",
    path: "assets/UI Elements/Buttons/Button_Hover_3Slides.png",
  },
  {
    key: "SmallBlueRoundButton_Regular",
    path: "assets/UI Elements/Buttons/SmallBlueRoundButton_Regular.png",
  },
  {
    key: "SmallBlueRoundButton_Hover",
    path: "assets/UI Elements/Buttons/SmallBlueRoundButton_Hover.png",
  },
  {
    key: "SmallBlueRoundButton_Pressed",
    path: "assets/UI Elements/Buttons/SmallBlueRoundButton_Pressed.png",
  },
  {
    key: "SmallBlueRoundButton_Disabled_Regular",
    path: "assets/UI Elements/Buttons/SmallBlueRoundButton_Disabled_Regular.png",
  },
  {
    key: "TinyRoundBlueButton",
    path: "assets/UI Elements/Buttons/TinyRoundBlueButton.png",
  },
  {
    key: "Button_Blue",
    path: "assets/UI Elements/Buttons/Button_Blue.png",
  },
  {
    key: "Button_Disable",
    path: "assets/UI Elements/Buttons/Button_Disable.png",
  },
  {
    key: "Button_Hover",
    path: "assets/UI Elements/Buttons/Button_Hover.png",
  },
  {
    key: "BigBar_Base",
    path: "assets/UI Elements/Bars/BigBar_Base.png",
  },
  {
    key: "BigBar_Fill",
    path: "assets/UI Elements/Bars/BigBar_Fill.png",
  },
  {
    key: "SmallBar_Base",
    path: "assets/UI Elements/Bars/SmallBar_Base.png",
  },
  {
    key: "SmallBar_Fill",
    path: "assets/UI Elements/Bars/SmallBar_Fill.png",
  },
  { key: "Cursor_1", path: "assets/UI Elements/Cursors/Cursor_01.png" },
  { key: "Cursor_2", path: "assets/UI Elements/Cursors/Cursor_02.png" },
  { key: "Cursor_3", path: "assets/UI Elements/Cursors/Cursor_03.png" },
  { key: "Cursor_4", path: "assets/UI Elements/Cursors/Cursor_04.png" },
  { key: "pauseIcon", path: "assets/UI Elements/Icons/Icon_15.png" },
  { key: "coinIcon", path: "assets/UI Elements/Icons/Icon_03.png" },
  { key: "meatIcon", path: "assets/UI Elements/Icons/Icon_04.png" },
  { key: "swordIcon", path: "assets/UI Elements/Icons/Icon_05.png" },
  { key: "shieldIcon", path: "assets/UI Elements/Icons/Icon_06.png" },
  { key: "playIcon", path: "assets/UI Elements/Icons/Icon_07.png" },
  { key: "backIcon", path: "assets/UI Elements/Icons/Icon_08.png" },
  { key: "closeIcon", path: "assets/UI Elements/Icons/Icon_09.png" },
  { key: "logoWordmark", path: "assets/UI Elements/Icons/logo_wordmark2.png" },
  { key: "minimize", path: "assets/UI Elements/Cursors/Minimize.png" },
  { key: "maximize", path: "assets/UI Elements/Cursors/Maximize.png" },
  { key: "jumpIcon", path: "assets/UI Elements/Icons/Icon_13.png" },
  {
    key: "Google_SignIn_Light",
    path: "assets/branding/google-sign-in.png",
  },
  {
    key: "Facebook_SignIn",
    path: "assets/UI Elements/Icons/Icon_20.png",
  },
  ...AVATARS,
  ...Array.from({ length: BANNER_FRAMES }, (_, index) => {
    const n = String(index + 1).padStart(2, "0");
    return {
      key: `banner_${n}`,
      path: `assets/UI Elements/Banners/output/composite_${n}.png`,
    };
  }),
];

// =============================================
// 🗺️ Tilemap JSON Registry
// =============================================
export interface TilemapEntry {
  key: string; // Phaser cache key (this.make.tilemap({ key }) mein use hoga)
  path: string; // public/ ke relative path
}

export const TILEMAPS: TilemapEntry[] = [
  { key: "map", path: "map/firstMap.json" },
];

export const MEDIEVAL_SHARP_FONT = {
  texture: "assets/fonts/medieval_sharp.png",
  data: "assets/fonts/medieval_sharp.xml",
};
