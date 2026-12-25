import Phaser from "phaser";
import { type AnimatedTile, BoundaryType, EnemyType, TerrainType } from "@/types/game.types";
import { DEPTH } from "@/config/DepthConfig";
import {
  ELEVATED_AUTOTILE,
  FLAT_AUTOTILE,
  FOAM_ANIMATION,
  FOAM_TILE,
  ROCK_ANIMATION,
  SHADOW_TILE,
  cliffTileIndex,
  get3x3Index,
} from "@/dungeon/Autotile";
import { chunkSeed, mulberry32 } from "@/world/PerlinNoise";
import { collectLandMasks, landTransitionFrame } from "@/world/LandTransitions";
import type { TerrainSampler } from "@/world/TerrainSampler";
import type { Scenery } from "@/world/Scenery";
import {
  BIOME_TILESET_KEYS,
  ELEVATION_TILESET_KEY,
  FOAM_TILESET_KEY,
  LAND_TRANSITIONS_KEY,
  ROCKS_TILESET_KEY,
  SHADOW_TILESET_KEY,
  WORLD_CONFIG,
  enemyPool,
  tilesetFirstGid,
} from "@/world/WorldConfig";

const HALO = 1;

const BOUNDARY_DATA_KEY = "boundaryType"; // read by the GameScene collider callback and ProjectileSystem

// Layer stack (depth offsets above DEPTH.TERRAIN), same order as IslandGenerator.
const LAYER = {
  FOAM_BOTTOM: { name: "foam-bottom", depth: 1 },
  FOAM_RIGHT: { name: "foam-right", depth: 2 },
  ROCKS: { name: "rocks", depth: 2.5 },
  FOAM_TOP: { name: "foam-top", depth: 3 },
  FOAM_LEFT: { name: "foam-left", depth: 4 },
  FLAT: { name: "flat", depth: 5 },
  SHADOW: { name: "shadow", depth: 6 },
  CLIFF: { name: "cliff", depth: 7 },
  ELEVATED: { name: "elevated", depth: 8 },
} as const;

type LayerDef = (typeof LAYER)[keyof typeof LAYER];

const flatLayers = BIOME_TILESET_KEYS.map((_, biome) =>
  biome === 0 ? LAYER.FLAT : { name: `flat-biome-${biome}`, depth: LAYER.FLAT.depth },
);
const blendLayers = BIOME_TILESET_KEYS.map((_, i) => ({
  name: `land-blend-${i}`, depth: LAYER.FLAT.depth + (i + 1) * 0.1,
}));

export interface ChunkEnemySpawn {
  /** Stable within the chunk: lets WorldManager remember which spawns were killed. */
  index: number;
  x: number;
  y: number;
  type: EnemyType;
}

export interface ChunkContext {
  scene: Phaser.Scene;
  sampler: TerrainSampler;
  scenery?: Scenery;
  /** Shared group every chunk adds its merged cliff and shore rectangles to. */
  boundaries: Phaser.Physics.Arcade.StaticGroup;
  /** Player spawn tile: enemies never spawn within ENEMY.SAFE_RADIUS_TILES of it. */
  spawnTile: { tx: number; ty: number };
}

export const chunkKey = (cx: number, cy: number): string => `${cx},${cy}`;

/**
 * One CHUNK_SIZE x CHUNK_SIZE block of the infinite world.
 *
 * Autotiling uses a one-tile halo. Shadows and rocks sample farther through the same sampler.
 * Layers are created lazily, so open-ocean and inland chunks only pay for what they draw.
 */
export class TerrainChunk {
  readonly key: string;
  readonly enemySpawns: ChunkEnemySpawn[] = [];

  private map?: Phaser.Tilemaps.Tilemap;
  private readonly layers = new Map<string, Phaser.Tilemaps.TilemapLayer>();
  private readonly tilesets = new Map<string, Phaser.Tilemaps.Tileset>();
  private readonly zones: Phaser.GameObjects.Zone[] = [];
  private readonly animated: AnimatedTile[] = [];
  private visible = true;
  private animationFrame = -1;

  constructor(
    private readonly ctx: ChunkContext,
    readonly cx: number,
    readonly cy: number,
  ) {
    this.key = chunkKey(cx, cy);
  }

  build(): void {
    const { scene, sampler } = this.ctx;
    const cfg = WORLD_CONFIG;
    const N = cfg.CHUNK_SIZE;
    const ts = cfg.TILE_SIZE;
    const span = N + 2 * HALO;
    const tx0 = this.cx * N;
    const ty0 = this.cy * N;

    const terrain = sampler.fillTerrain(tx0 - HALO, ty0 - HALO, span, span);
    const biomes = sampler.fillBiomes(tx0 - HALO, ty0 - HALO, span, span, terrain);

    const idx = (x: number, y: number) => (y + HALO) * span + (x + HALO);
    const at = (x: number, y: number): TerrainType =>
      x >= -HALO && x < N + HALO && y >= -HALO && y < N + HALO
        ? terrain[idx(x, y)]
        : sampler.terrainAtTile(tx0 + x, ty0 + y);
    const isLand = (x: number, y: number) => at(x, y) !== TerrainType.WATER;
    const isElev = (x: number, y: number) => at(x, y) === TerrainType.ELEVATED;
    // A cliff face sits on the FLAT row directly below a plateau tile (same rule as IslandGenerator).
    const isCliff = (x: number, y: number) => isElev(x, y - 1) && !isElev(x, y) && isLand(x, y);

    this.map = scene.make.tilemap({ tileWidth: ts, tileHeight: ts, width: N, height: N });

    const masks = new Uint8Array(BIOME_TILESET_KEYS.length);

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (!isLand(x, y)) {
          this.placeWaterFoam(x, y, isLand);
          continue;
        }

        // Coast foam shows from under the land edge.
        if (!isLand(x - 1, y) || !isLand(x + 1, y) || !isLand(x, y + 1) || !isLand(x, y - 1)) {
          this.putFoam(LAYER.FOAM_BOTTOM, FOAM_TILE.LAND_EDGE, x, y);
        }

        const cell = idx(x, y);
        const biome = biomes[cell];
        const sheet = BIOME_TILESET_KEYS[biome];
        const index = get3x3Index(x, y, isLand, FLAT_AUTOTILE);
        this.layer(flatLayers[biome], sheet).putTileAt(tilesetFirstGid(sheet) + index, x, y, false);

        collectLandMasks(terrain, biomes, cell, span, masks);
        let overlaps = 0;
        for (let owner = biome + 1; owner < masks.length; owner++) {
          if (!masks[owner]) continue;
          // Different materials share the atlas and layer unless they overlap in this cell.
          this.layer(blendLayers[overlaps], LAND_TRANSITIONS_KEY).putTileAt(
            tilesetFirstGid(LAND_TRANSITIONS_KEY) + landTransitionFrame(owner, masks[owner]), x, y, false,
          );
          overlaps++;
        }

        if (isElev(x, y)) {
          this.layer(LAYER.ELEVATED, ELEVATION_TILESET_KEY).putTileAt(
            tilesetFirstGid(ELEVATION_TILESET_KEY) + get3x3Index(x, y, isElev, ELEVATED_AUTOTILE),
            x,
            y,
            false,
          );
        }

        if (isCliff(x, y)) {
          this.layer(LAYER.CLIFF, ELEVATION_TILESET_KEY).putTileAt(
            tilesetFirstGid(ELEVATION_TILESET_KEY) + cliffTileIndex(isElev, x, y),
            x,
            y,
            false,
          );
          this.putShadow(SHADOW_TILE.CLIFF, x, y);
        } else if (isCliff(x, y - 1) && !isElev(x, y)) {
          this.putShadow(SHADOW_TILE.BELOW_CLIFF, x, y);
        }
      }
    }

    this.placeRocks(isLand);
    this.buildBoundaries(at, isCliff, isLand);
    this.generateEnemySpawns(at, tx0, ty0);
    if (this.ctx.scenery) {
      this.zones.push(...this.ctx.scenery.populate(
        sampler.seed, tx0, ty0, N, N, at, this.enemySpawns,
      ));
    }
  }

  updateView(view: Phaser.Geom.Rectangle, frame: number): void {
    const size = WORLD_CONFIG.CHUNK_SIZE * WORLD_CONFIG.TILE_SIZE;
    const x = this.cx * size;
    const y = this.cy * size;
    const visible = x < view.right && x + size > view.left && y < view.bottom && y + size > view.top;
    if (visible !== this.visible) {
      this.visible = visible;
      for (const layer of this.layers.values()) layer.setVisible(visible);
    }

    // Returning chunks jump straight to the shared foam and rock frame.
    if (!visible || frame === this.animationFrame) return;
    this.animationFrame = frame;
    for (const a of this.animated) {
      a.tile.index = a.firstgid + a.baseIndex + (frame % a.frameCount) * a.frameStep;
    }
  }

  /** Removes ONLY this chunk's tilemap, boundary bodies and animated tiles. */
  destroy(): void {
    for (const zone of this.zones) zone.destroy(); // also removes it from the shared group and the physics world
    this.zones.length = 0;
    this.animated.length = 0;
    this.layers.clear();
    this.tilesets.clear();
    this.map?.destroy();
    this.map = undefined;
  }

  // ---- layers and tilesets ---------------------------------------------------------------------

  private tileset(key: string): Phaser.Tilemaps.Tileset {
    let tileset = this.tilesets.get(key);
    if (!tileset) {
      const size = WORLD_CONFIG.TILE_SIZE;
      const created = this.map?.addTilesetImage(key, key, size, size, 0, 0, tilesetFirstGid(key));
      if (!created) throw new Error(`[World] Tileset texture "${key}" is not loaded`);
      tileset = created;
      this.tilesets.set(key, tileset);
    }
    return tileset;
  }

  private layer(def: { name: string; depth: number }, tilesetKey: string) {
    let layer = this.layers.get(def.name);
    if (!layer) {
      const { CHUNK_SIZE, TILE_SIZE } = WORLD_CONFIG;
      const size = CHUNK_SIZE * TILE_SIZE;
      // With null cells Phaser's putTileAt allocates only painted tiles, even on sparse foam layers.
      this.map?.layers.push(
        new Phaser.Tilemaps.LayerData({
          name: def.name,
          width: CHUNK_SIZE,
          height: CHUNK_SIZE,
          tileWidth: TILE_SIZE,
          tileHeight: TILE_SIZE,
          data: Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(null)),
        }),
      );
      const created = this.map?.createLayer(
        def.name,
        this.tileset(tilesetKey),
        this.cx * size,
        this.cy * size,
      );
      if (!(created instanceof Phaser.Tilemaps.TilemapLayer)) {
        throw new Error(`[World] Could not create layer "${def.name}"`);
      }
      created.setDepth(DEPTH.TERRAIN + def.depth);
      layer = created;
      this.layers.set(def.name, layer);
    }
    return layer;
  }

  // ---- decoration ------------------------------------------------------------------------------

  private putFoam(def: LayerDef, baseIndex: number, x: number, y: number): void {
    const gid = tilesetFirstGid(FOAM_TILESET_KEY);
    const tile = this.layer(def, FOAM_TILESET_KEY).putTileAt(gid + baseIndex, x, y, false);
    if (tile) this.animated.push({ tile, firstgid: gid, baseIndex, ...FOAM_ANIMATION });
  }

  private putShadow(index: number, x: number, y: number): void {
    this.layer(LAYER.SHADOW, SHADOW_TILESET_KEY).putTileAt(
      tilesetFirstGid(SHADOW_TILESET_KEY) + index,
      x,
      y,
      false,
    );
  }

  private placeWaterFoam(x: number, y: number, isLand: (x: number, y: number) => boolean): void {
    if (isLand(x, y - 1)) this.putFoam(LAYER.FOAM_BOTTOM, FOAM_TILE.BOTTOM, x, y);
    else if (isLand(x - 1, y - 1) && !isLand(x - 1, y)) {
      this.putFoam(LAYER.FOAM_BOTTOM, FOAM_TILE.BOTTOM_RIGHT, x, y);
    }

    if (isLand(x - 1, y)) this.putFoam(LAYER.FOAM_RIGHT, FOAM_TILE.RIGHT, x, y);
    else if (isLand(x - 1, y + 1) && !isLand(x, y + 1)) {
      this.putFoam(LAYER.FOAM_RIGHT, FOAM_TILE.TOP_RIGHT, x, y);
    }

    if (isLand(x, y + 1)) this.putFoam(LAYER.FOAM_TOP, FOAM_TILE.TOP, x, y);
    else if (isLand(x + 1, y + 1) && !isLand(x + 1, y)) {
      this.putFoam(LAYER.FOAM_TOP, FOAM_TILE.TOP_LEFT, x, y);
    }

    if (isLand(x + 1, y)) this.putFoam(LAYER.FOAM_LEFT, FOAM_TILE.LEFT, x, y);
    else if (isLand(x + 1, y - 1) && !isLand(x, y - 1)) {
      this.putFoam(LAYER.FOAM_LEFT, FOAM_TILE.BOTTOM_LEFT, x, y);
    }
  }

  /** A few animated rocks in open water (no land within 2 tiles), chosen from the chunk's own seed. */
  private placeRocks(isLand: (x: number, y: number) => boolean): void {
    const N = WORLD_CONFIG.CHUNK_SIZE;
    const rng = mulberry32(chunkSeed(this.ctx.sampler.seed ^ 0x51ed270b, this.cx, this.cy));
    const used = new Set<number>();

    for (let i = 0; i < WORLD_CONFIG.ROCKS_PER_CHUNK; i++) {
      // Always draw both values so the sequence does not depend on earlier rejections.
      const x = Math.floor(rng() * N);
      const y = Math.floor(rng() * N);
      let open = !used.has(y * N + x);
      for (let dy = -2; dy <= 2 && open; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (isLand(x + dx, y + dy)) {
            open = false;
            break;
          }
        }
      }
      if (!open) continue;

      used.add(y * N + x);
      const gid = tilesetFirstGid(ROCKS_TILESET_KEY);
      const tile = this.layer(LAYER.ROCKS, ROCKS_TILESET_KEY).putTileAt(
        gid + ROCK_ANIMATION.baseIndex,
        x,
        y,
        false,
      );
      if (tile) this.animated.push({ tile, firstgid: gid, ...ROCK_ANIMATION });
    }
  }

  // ---- physics ---------------------------------------------------------------------------------

  /**
   * Merge cliff faces, sides, north edges and shore tiles.
   * The tile above or left of an edge owns its collider, including at chunk borders.
   */
  private buildBoundaries(
    at: (x: number, y: number) => TerrainType,
    isCliff: (x: number, y: number) => boolean,
    isLand: (x: number, y: number) => boolean,
  ): void {
    const { CHUNK_SIZE: N, TILE_SIZE: ts } = WORLD_CONFIG;
    const runs = (matches: (i: number) => boolean, add: (start: number, length: number) => void) => {
      let start = -1;
      for (let i = 0; i <= N; i++) {
        if (i < N && matches(i)) {
          if (start < 0) start = i;
        } else if (start >= 0) {
          add(start * ts, (i - start) * ts);
          start = -1;
        }
      }
    };

    const { FLAT, ELEVATED, WATER } = TerrainType;
    for (let i = 0; i < N; i++) {
      // Leave approach space on the cliff-face tile for the player's jump.
      runs(
        (x) => isCliff(x, i),
        (left, width) => this.addZone(left, i * ts, width, ts / 2, BoundaryType.CLIFF),
      );
      runs(
        (x) => at(x, i) === WATER &&
          (isLand(x, i - 1) || isLand(x, i + 1) || isLand(x - 1, i) || isLand(x + 1, i)),
        (left, width) => this.addZone(left, i * ts, width, ts, BoundaryType.SHORE),
      );
      runs(
        (x) => at(x, i) === FLAT && at(x, i + 1) === ELEVATED,
        (left, width) => this.addZone(left, (i + 1) * ts - 1, width, 2, BoundaryType.CLIFF),
      );
      runs(
        (y) => {
          const left = at(i, y);
          const right = at(i + 1, y);
          return (left === FLAT && right === ELEVATED) || (left === ELEVATED && right === FLAT);
        },
        (top, height) => this.addZone((i + 1) * ts - 1, top, 2, height, BoundaryType.CLIFF),
      );
    }
  }

  private addZone(left: number, top: number, width: number, height: number, type: BoundaryType): void {
    const { scene, boundaries } = this.ctx;
    const size = WORLD_CONFIG.CHUNK_SIZE * WORLD_CONFIG.TILE_SIZE;
    // The static group supplies the body. Keep collision-only zones off the display list.
    const zone = new Phaser.GameObjects.Zone(
      scene,
      this.cx * size + left + width / 2,
      this.cy * size + top + height / 2,
      width,
      height,
    );
    zone.setData(BOUNDARY_DATA_KEY, type);
    boundaries.add(zone);
    this.zones.push(zone);
  }

  // ---- enemies ---------------------------------------------------------------------------------

  /**
   * Deterministic from (world seed, chunk coords) and the chunk's terrain: the same chunk always
   * yields the same spawns, in the same order. Tier by Chebyshev chunk distance from (0, 0).
   */
  private generateEnemySpawns(
    at: (x: number, y: number) => TerrainType,
    tx0: number,
    ty0: number,
  ): void {
    const { MAX_PER_CHUNK, SAFE_RADIUS_TILES } = WORLD_CONFIG.ENEMY;
    const N = WORLD_CONFIG.CHUNK_SIZE;
    const distance = Math.max(Math.abs(this.cx), Math.abs(this.cy));

    const rng = mulberry32(chunkSeed(this.ctx.sampler.seed, this.cx, this.cy));
    const count = Math.floor(rng() * (MAX_PER_CHUNK + 1));
    if (count === 0) return;

    // Interior tiles only: the whole 3x3 is the same surface, so no spawn lands on a cliff row,
    // a shore rect or a plateau rim.
    const sameSurface = (x: number, y: number, surface: TerrainType): boolean => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (at(x + dx, y + dy) !== surface) return false;
        }
      }
      return true;
    };

    const open: { x: number; y: number }[] = [];
    const plateau: { x: number; y: number }[] = [];
    const { tx, ty } = this.ctx.spawnTile;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = tx0 + x - tx;
        const dy = ty0 + y - ty;
        if (dx * dx + dy * dy < SAFE_RADIUS_TILES * SAFE_RADIUS_TILES) continue;
        if (sameSurface(x, y, TerrainType.FLAT)) open.push({ x, y });
        else if (sameSurface(x, y, TerrainType.ELEVATED)) plateau.push({ x, y });
      }
    }

    const ts = WORLD_CONFIG.TILE_SIZE;
    // Draw both a type and one of its valid tiles without replacement.
    const pool = [];
    if (open.length) {
      for (const type of enemyPool(false, distance)) pool.push({ type, candidates: open });
    }
    if (plateau.length) {
      for (const type of enemyPool(true, distance)) pool.push({ type, candidates: plateau });
    }
    while (pool.length && this.enemySpawns.length < count) {
      const [{ type, candidates }] = pool.splice(Math.floor(rng() * pool.length), 1);
      if (!candidates.length) continue;
      const [tile] = candidates.splice(Math.floor(rng() * candidates.length), 1);
      this.enemySpawns.push({
        index: this.enemySpawns.length,
        x: (tx0 + tile.x) * ts + ts / 2,
        y: (ty0 + tile.y) * ts + ts / 2,
        type,
      });
    }
  }
}
