import { ROLES, type Role } from "../../rooms/protocol";
import { TerrainType } from "@/types/game.types";
import { PerlinNoise } from "@/world/PerlinNoise";
import {
  SAND_BIOME,
  WORLD_CONFIG,
  type BiomeId,
  type WorldConfig,
} from "@/world/WorldConfig";

export interface TileSample {
  terrain: TerrainType;
  biome: BiomeId;
  rawHeight: number;
}

export interface TilePoint {
  tx: number;
  ty: number;
  /** World px of the tile center. */
  x: number;
  y: number;
}

export type SpawnGroup = Partial<Record<Role, TilePoint>> & { host: TilePoint };

/**
 * Stateless terrain model: every answer is a pure function of (seed, tx, ty), so no world array is
 * kept in memory and any coordinate (including negative ones) works before any chunk is rendered.
 */
export class TerrainSampler {
  private readonly elevationNoise: PerlinNoise;
  private readonly biomeNoise: PerlinNoise;

  constructor(
    readonly seed: number,
    private readonly cfg: WorldConfig = WORLD_CONFIG,
  ) {
    this.elevationNoise = new PerlinNoise(seed);
    this.biomeNoise = new PerlinNoise(seed ^ cfg.BIOME.seedOffset);
  }

  elevationAt(tx: number, ty: number): number {
    return this.elevationNoise.ridged01(tx, ty, this.cfg.ELEVATION);
  }

  biomeAtTile(tx: number, ty: number, at = this.terrainAtTile): BiomeId {
    if (
      at(tx, ty) === TerrainType.FLAT &&
      (at(tx - 1, ty) === TerrainType.WATER ||
        at(tx + 1, ty) === TerrainType.WATER ||
        at(tx, ty - 1) === TerrainType.WATER ||
        at(tx, ty + 1) === TerrainType.WATER)
    ) {
      return SAND_BIOME;
    }

    const v = this.biomeNoise.fbm01(tx, ty, this.cfg.BIOME);
    const cuts = this.cfg.BIOME.thresholds;
    for (let i = 0; i < cuts.length; i++) {
      if (v < cuts[i]) return i as BiomeId;
    }
    return cuts.length as BiomeId;
  }

  terrainAt(worldX: number, worldY: number): TileSample {
    const tx = Math.floor(worldX / this.cfg.TILE_SIZE);
    const ty = Math.floor(worldY / this.cfg.TILE_SIZE);
    const rawHeight = this.elevationAt(tx, ty);
    return {
      terrain: this.classify(rawHeight),
      biome: this.biomeAtTile(tx, ty),
      rawHeight,
    };
  }

  readonly terrainAtTile = (tx: number, ty: number): TerrainType =>
    this.classify(this.elevationAt(tx, ty));

  /** O(1). Arrow property so it can be handed straight to `player.attachElevation(terrainAt)`. */
  readonly terrainAtWorld = (worldX: number, worldY: number): TerrainType =>
    this.terrainAtTile(
      Math.floor(worldX / this.cfg.TILE_SIZE),
      Math.floor(worldY / this.cfg.TILE_SIZE),
    );

  /**
   * Terrain for a rectangle of tiles, row-major (index = row * w + col).
   * Identical, tile for tile, to `terrainAtTile`.
   */
  fillTerrain(tx0: number, ty0: number, w: number, h: number): Uint8Array {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        out[y * w + x] = this.terrainAtTile(tx0 + x, ty0 + y);
      }
    }
    return out;
  }

  fillBiomes(
    tx0: number,
    ty0: number,
    w: number,
    h: number,
    terrain = this.fillTerrain(tx0, ty0, w, h),
  ): Uint8Array {
    // Only beach neighbors beyond the sampled rectangle need another noise lookup.
    const at = (tx: number, ty: number): TerrainType => {
      const x = tx - tx0;
      const y = ty - ty0;
      return x >= 0 && x < w && y >= 0 && y < h
        ? terrain[y * w + x]
        : this.terrainAtTile(tx, ty);
    };
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        out[y * w + x] = this.biomeAtTile(tx0 + x, ty0 + y, at);
      }
    }
    return out;
  }

  /**
   * Spiral search from the origin for a flat tile with flat neighbors.
   */
  private *safeSpawns(): Generator<TilePoint, null> {
    for (let r = 0; r <= this.cfg.SPAWN_SEARCH_RADIUS; r++) {
      for (let dy = -r; dy <= r; dy++) {
        const edgeRow = dy === -r || dy === r;
        const step = edgeRow || r === 0 ? 1 : 2 * r; // interior rows only touch the ring's two sides
        for (let dx = -r; dx <= r; dx += step) {
          if (this.isOpenFlat(dx, dy)) yield this.toPoint(dx, dy);
        }
      }
    }
    return null;
  }

  findSafeSpawn(): TilePoint | null {
    return this.safeSpawns().next().value;
  }

  findSafeSpawns(roles: readonly Role[]): SpawnGroup | null {
    if (
      roles.length < 2 ||
      roles.length > ROLES.length ||
      roles[0] !== "host" ||
      new Set(roles).size !== roles.length
    )
      return null;
    const directions = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ] as const;
    for (const host of this.safeSpawns()) {
      const points = [host];
      for (const origin of points) {
        for (const [dx, dy] of directions) {
          const tx = origin.tx + dx;
          const ty = origin.ty + dy;
          if (
            Math.max(Math.abs(tx), Math.abs(ty)) >
              this.cfg.SPAWN_SEARCH_RADIUS ||
            points.some((p) => p.tx === tx && p.ty === ty) ||
            !this.isOpenFlat(tx, ty)
          )
            continue;
          points.push(this.toPoint(tx, ty));
          if (points.length === roles.length) {
            const spawns: SpawnGroup = { host };
            roles.forEach((role, i) => (spawns[role] = points[i]));
            return spawns;
          }
        }
      }
    }
    return null;
  }

  private toPoint(tx: number, ty: number): TilePoint {
    const ts = this.cfg.TILE_SIZE;
    return { tx, ty, x: tx * ts + ts / 2, y: ty * ts + ts / 2 };
  }

  private isOpenFlat(tx: number, ty: number): boolean {
    const c = this.cfg.SPAWN_CLEARANCE;
    for (let dy = -c; dy <= c; dy++) {
      for (let dx = -c; dx <= c; dx++) {
        if (this.terrainAtTile(tx + dx, ty + dy) !== TerrainType.FLAT)
          return false;
      }
    }
    return true;
  }

  private classify(h: number): TerrainType {
    const e = this.cfg.ELEVATION;
    if (h < e.waterLevel) return TerrainType.WATER;
    return h < e.elevatedLevel ? TerrainType.FLAT : TerrainType.ELEVATED;
  }
}
