import { EnemyType } from "@/types/game.types";
import type { RidgedShape, NoiseShape } from "@/world/PerlinNoise";

export interface ElevationConfig extends RidgedShape {
  /** Heights below this are WATER. Normalized 0..1. */
  waterLevel: number;
  /** Heights at or above this are ELEVATED; between the two levels is FLAT. */
  elevatedLevel: number;
}

export interface BiomeConfig extends NoiseShape {
  /** XORed into the world seed so the biome channel is independent of elevation. */
  seedOffset: number;
  /** Ascending cut points for the seven biome sheets. */
  thresholds: readonly [number, number, number, number, number, number];
}

export interface EnemyTier {
  /** Chebyshev chunk distance from (0, 0) at which these types start to appear. */
  minChunkDistance: number;
  types: readonly EnemyType[];
  /** Spawn only on the interior of plateaus. */
  elevatedOnly?: boolean;
}

export interface WorldConfig {
  TILE_SIZE: number;
  CHUNK_SIZE: number;
  LOAD_RADIUS: number;
  UNLOAD_RADIUS: number;
  MAX_CHUNKS_PER_FRAME: number;
  ELEVATION: ElevationConfig;
  BIOME: BiomeConfig;
  SPAWN_SEARCH_RADIUS: number;
  /** A tile is a safe spawn when every tile within this Chebyshev radius is FLAT. */
  SPAWN_CLEARANCE: number;
  FOAM_FRAME_MS: number;
  ROCKS_PER_CHUNK: number;
  OCEAN_COLOR: number;
  ENEMY: {
    MAX_PER_CHUNK: number;
    /** No enemies spawn within this many tiles of the player spawn tile. */
    SAFE_RADIUS_TILES: number;
    TIERS: readonly EnemyTier[];
  };
}

export const WORLD_CONFIG: WorldConfig = {
  TILE_SIZE: 64,
  CHUNK_SIZE: 16,
  LOAD_RADIUS: 2,
  UNLOAD_RADIUS: 3,
  MAX_CHUNKS_PER_FRAME: 2,
  ELEVATION: {
    wavelength: 40,
    octaves: 4,
    persistence: 0.5,
    amplitude: 1,
    peaks: 0.1,
    exponent: 2,
    waterLevel: 0.3,
    elevatedLevel: 0.52,
  },
  BIOME: {
    wavelength: 72,
    octaves: 2,
    persistence: 0.5,
    amplitude: 1,
    seedOffset: 0x5bd1e995,
    thresholds: [0.385, 0.445, 0.49, 0.53, 0.565, 0.6],
  },
  SPAWN_SEARCH_RADIUS: 96,
  SPAWN_CLEARANCE: 1,
  FOAM_FRAME_MS: 100,
  ROCKS_PER_CHUNK: 2,
  OCEAN_COLOR: 0x47aba9,
  ENEMY: {
    MAX_PER_CHUNK: 3,
    SAFE_RADIUS_TILES: 20,
    TIERS: [
      {
        minChunkDistance: 1,
        types: [
          EnemyType.SLIME, EnemyType.SKELETON, EnemyType.GNOME, EnemyType.BAT,
          EnemyType.BEE, EnemyType.BARREL, EnemyType.THIEF, EnemyType.TORCH,
          EnemyType.TORCH_GOBLIN,
        ],
      },
      {
        minChunkDistance: 2,
        types: [EnemyType.GNOLL, EnemyType.LIZARD, EnemyType.IMP, EnemyType.SLINGER],
      },
      {
        minChunkDistance: 3,
        types: [
          EnemyType.LANCER, EnemyType.BOMBFISH, EnemyType.HARPOON_FISH,
          EnemyType.TNT, EnemyType.SHAMAN,
        ],
      },
      {
        minChunkDistance: 4,
        types: [EnemyType.BEAR, EnemyType.PANDA, EnemyType.PIG_RIDER, EnemyType.TURTLE],
      },
      {
        minChunkDistance: 6,
        types: [EnemyType.GOBLIN, EnemyType.TROLL, EnemyType.MINOTAUR],
        elevatedOnly: true,
      },
    ],
  },
};

export function enemyPool(elevated: boolean, distance = Infinity): EnemyType[] {
  return WORLD_CONFIG.ENEMY.TIERS.flatMap((tier) =>
    distance >= tier.minChunkDistance && (tier.elevatedOnly ?? false) === elevated
      ? tier.types
      : [],
  );
}

/** Higher indices paint over lower ones at flat land boundaries. Sand keeps its full shore tile. */
export const BIOME_TILESET_KEYS = [
  "Tilemap_color3",
  "Tilemap_color1",
  "Tilemap_color2",
  "Tilemap_color4",
  "Tilemap_color5",
  "Tilemap_color6",
  "Tilemap_color7",
] as const;

export type BiomeId = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const SAND_BIOME = 6 satisfies BiomeId;

/** Sheet providing plateau tiles and cliff faces for every biome (what IslandGenerator uses today). */
export const ELEVATION_TILESET_KEY = "Tilemap_color1";

export const FOAM_TILESET_KEY = "Water Foam1";
export const SHADOW_TILESET_KEY = "Shadow";
export const ROCKS_TILESET_KEY = "Water_Rocks_01";
export const LAND_TRANSITIONS_KEY = "land-transitions";

const SHEET_GID_BASE = 200;
const SHEET_GID_STRIDE = 64; // a 9x6 color sheet has 54 tiles

/**
 * firstgid per tileset key. Each chunk builds its own Tilemap, so gids only need to be unique inside
 * one chunk. Foam animates up to index 98 + 15 * 3 = 143, hence the gap before the color sheets.
 */
const FIRST_GIDS: Record<string, number> = {
  [FOAM_TILESET_KEY]: 2,
  [SHADOW_TILESET_KEY]: 150,
  [ROCKS_TILESET_KEY]: SHEET_GID_BASE + BIOME_TILESET_KEYS.length * SHEET_GID_STRIDE,
  [LAND_TRANSITIONS_KEY]: SHEET_GID_BASE + (BIOME_TILESET_KEYS.length + 1) * SHEET_GID_STRIDE,
};
BIOME_TILESET_KEYS.forEach((key, i) => {
  FIRST_GIDS[key] = SHEET_GID_BASE + i * SHEET_GID_STRIDE;
});

export function tilesetFirstGid(key: string): number {
  const gid = FIRST_GIDS[key];
  if (gid === undefined) throw new Error(`[World] No firstgid registered for tileset "${key}"`);
  return gid;
}
