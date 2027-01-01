import Phaser from "phaser";
import type { Enemy } from "@/entities/enemies/Enemy";
import type { SpawnManager } from "@/systems/SpawnManager";
import { TerrainType } from "@/types/game.types";
import { TerrainChunk, chunkKey } from "@/world/TerrainChunk";
import { bakeLandTransitions } from "@/world/LandTransitions";
import { TerrainSampler, type SpawnGroup, type TilePoint } from "@/world/TerrainSampler";
import { WORLD_CONFIG } from "@/world/WorldConfig";

export interface WorldStart {
  seed: number;
  spawn: { x: number; y: number };
  shield: { x: number; y: number };
}

interface QueuedChunk {
  key: string;
  cx: number;
  cy: number;
  d2: number;
}

interface OwnedEnemy {
  key: string;
  index: number;
}

/**
 * Streams terrain chunks around the player and owns everything that belongs to the infinite world:
 * the sampler, the shared boundary group, the ocean backdrop and the enemies chunks spawn.
 * It registers no EventBus listeners (kills are detected through each enemy's own destroy event),
 * and `destroy()` tears down every Phaser object it created.
 */
export class WorldManager {
  /** Shared by every chunk; collide the player, enemies and projectiles with this one group. */
  boundaries!: Phaser.Physics.Arcade.StaticGroup;

  /** Pure O(1) lookup, valid before any chunk renders. Hand it to `player.attachElevation`. */
  readonly terrainAt = (worldX: number, worldY: number): TerrainType =>
    this.sampler.terrainAtWorld(worldX, worldY);

  /** Chunk keys whose spawned enemies have all been killed. */
  readonly clearedChunks = new Set<string>();

  private scene?: Phaser.Scene;
  private sampler!: TerrainSampler;
  private spawnTile: TilePoint = { tx: 0, ty: 0, x: 0, y: 0 };
  private readonly chunks = new Map<string, TerrainChunk>();
  private queue: QueuedChunk[] = [];
  private peers: { cx: number; cy: number }[] = [];
  private playerChunkX = Number.NaN;
  private playerChunkY = Number.NaN;
  private animationFrame = -1;

  private spawner?: SpawnManager;
  private readonly owners = new Map<Enemy, OwnedEnemy>();
  private readonly killedSpawns = new Map<string, Set<number>>();
  private destroyed = false;

  /**
   * Finds a safe spawn and queues the nearest chunks before creating the player.
   */
  init(
    scene: Phaser.Scene,
    seed: number = Math.floor(Math.random() * 2 ** 31),
    spawns?: SpawnGroup,
    role: keyof SpawnGroup = "host",
  ): WorldStart {
    this.scene = scene;
    this.destroyed = false;
    this.animationFrame = -1;
    bakeLandTransitions(scene.textures);
    this.sampler = new TerrainSampler(seed);
    const spawn = spawns?.[role] ?? this.sampler.findSafeSpawn();
    if (!spawn) throw new Error(`[World] No safe spawn found for seed ${seed}`);
    // Keep enemy exclusion identical while each camera loads its own starting chunk.
    this.spawnTile = spawns?.host ?? spawn;
    this.boundaries = scene.physics.add.staticGroup();

    // The ocean texture is solid, so the camera clear already draws the entire backdrop.
    scene.cameras.main.setBackgroundColor(WORLD_CONFIG.OCEAN_COLOR);
    scene.cameras.main.on(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.syncView, this);

    this.playerChunkX = Math.floor(spawn.tx / WORLD_CONFIG.CHUNK_SIZE);
    this.playerChunkY = Math.floor(spawn.ty / WORLD_CONFIG.CHUNK_SIZE);
    this.refreshWindow();

    return {
      seed,
      spawn: { x: spawn.x, y: spawn.y },
      shield: { x: spawn.x + WORLD_CONFIG.TILE_SIZE, y: spawn.y },
    };
  }

  /** Connects the enemy factory and spawns the enemies of every chunk that is already loaded. */
  attachSpawner(spawner: SpawnManager): void {
    this.spawner = spawner;
    for (const chunk of this.chunks.values()) this.spawnEnemies(chunk);
  }

  /** Call every frame with the same body position used by ElevationComponent. */
  update(time: number, playerX: number, playerY: number, peers: readonly { x: number; y: number }[] = []): void {
    if (!this.scene || this.destroyed) return;

    const chunkPx = WORLD_CONFIG.CHUNK_SIZE * WORLD_CONFIG.TILE_SIZE;
    const pcx = Math.floor(playerX / chunkPx);
    const pcy = Math.floor(playerY / chunkPx);
    const peersChanged = peers.length !== this.peers.length || peers.some((p, i) =>
      Math.floor(p.x / chunkPx) !== this.peers[i].cx || Math.floor(p.y / chunkPx) !== this.peers[i].cy
    );
    if (pcx !== this.playerChunkX || pcy !== this.playerChunkY || peersChanged) {
      this.peers = peers.map(p => ({ cx: Math.floor(p.x / chunkPx), cy: Math.floor(p.y / chunkPx) }));
      this.playerChunkX = pcx;
      this.playerChunkY = pcy;
      this.refreshWindow();
    }

    // Frame budget: never build more than MAX_CHUNKS_PER_FRAME, nearest first.
    for (let n = 0; n < WORLD_CONFIG.MAX_CHUNKS_PER_FRAME && this.queue.length > 0; n++) {
      const next = this.queue.shift();
      if (next && !this.chunks.has(next.key)) this.buildChunk(next.cx, next.cy);
    }

    // One shared animation clock, so chunks that stream in later are already in phase.
    this.animationFrame = Math.floor(time / WORLD_CONFIG.FOAM_FRAME_MS);
  }

  isChunkCleared(cx: number, cy: number): boolean {
    return this.clearedChunks.has(chunkKey(cx, cy));
  }

  get loadedChunkCount(): number {
    return this.chunks.size;
  }

  destroy(): void {
    this.destroyed = true;
    this.scene?.cameras.main?.off(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.syncView, this);
    for (const enemy of this.owners.keys()) enemy.destroy();
    this.owners.clear();
    this.killedSpawns.clear();
    this.clearedChunks.clear();
    this.queue = [];
    this.peers = [];
    for (const chunk of this.chunks.values()) chunk.destroy();
    this.chunks.clear();
    this.boundaries?.destroy(true);
    this.spawner = undefined;
    this.scene = undefined;
  }

  // ---- streaming -------------------------------------------------------------------------------

  /** Unload beyond UNLOAD_RADIUS (hysteresis over LOAD_RADIUS) and queue what is missing. */
  private refreshWindow(): void {
    const { LOAD_RADIUS, UNLOAD_RADIUS } = WORLD_CONFIG;

    for (const chunk of [...this.chunks.values()]) {
      const d = Math.max(Math.abs(chunk.cx - this.playerChunkX), Math.abs(chunk.cy - this.playerChunkY));
      if (d > UNLOAD_RADIUS && !this.peers.some(p =>
        Math.abs(chunk.cx - p.cx) <= 1 && Math.abs(chunk.cy - p.cy) <= 1
      )) this.unloadChunk(chunk.key);
    }

    const queued = new Map<string, QueuedChunk>();
    const queueAround = (x: number, y: number, radius: number) => {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const cx = x + dx;
          const cy = y + dy;
          const key = chunkKey(cx, cy);
          const d2 = dx * dx + dy * dy;
          if (!this.chunks.has(key) && d2 < (queued.get(key)?.d2 ?? Infinity)) {
            queued.set(key, { key, cx, cy, d2 });
          }
        }
      }
    };
    queueAround(this.playerChunkX, this.playerChunkY, LOAD_RADIUS);
    // Off-camera knights only need their immediate collider neighborhood.
    for (const peer of this.peers) queueAround(peer.cx, peer.cy, 1);
    this.queue = [...queued.values()].sort((a, b) => a.d2 - b.d2);
  }

  private buildChunk(cx: number, cy: number): void {
    if (!this.scene) return;
    const chunk = new TerrainChunk(
      {
        scene: this.scene,
        sampler: this.sampler,
        boundaries: this.boundaries,
        spawnTile: this.spawnTile,
      },
      cx,
      cy,
    );
    chunk.build();
    this.chunks.set(chunk.key, chunk);
    this.spawnEnemies(chunk);
  }

  private unloadChunk(key: string): void {
    const chunk = this.chunks.get(key);
    if (!chunk) return;

    for (const [enemy, info] of this.owners) {
      if (info.key === key) enemy.destroy();
    }

    chunk.destroy();
    this.chunks.delete(key);
  }

  // ---- enemies ---------------------------------------------------------------------------------

  private spawnEnemies(chunk: TerrainChunk): void {
    if (!this.spawner || this.clearedChunks.has(chunk.key)) return;
    const dead = this.killedSpawns.get(chunk.key);

    for (const spawn of chunk.enemySpawns) {
      if (dead?.has(spawn.index)) continue; // killed earlier in this run: stays dead on reload
      const enemy = this.spawner.spawnEnemyAt(spawn.x, spawn.y, spawn.type);
      if (!enemy) continue;
      this.owners.set(enemy, { key: chunk.key, index: spawn.index });
      enemy.once(Phaser.GameObjects.Events.DESTROY, () => this.onEnemyGone(enemy));
    }
  }

  /** Runs when an owned enemy is destroyed: by dying (after its fade) or by a chunk unloading. */
  private onEnemyGone(enemy: Enemy): void {
    const info = this.owners.get(enemy);
    this.owners.delete(enemy);
    if (!info || this.destroyed) return;
    if (!enemy.health.isDead()) return;

    let killed = this.killedSpawns.get(info.key);
    if (!killed) {
      killed = new Set<number>();
      this.killedSpawns.set(info.key, killed);
    }
    killed.add(info.index);
    if (killed.size === this.chunks.get(info.key)?.enemySpawns.length) {
      this.clearedChunks.add(info.key);
      this.killedSpawns.delete(info.key);
    }
  }

  // FOLLOW_UPDATE runs after camera movement and before Phaser collects visible layers.
  private syncView(cam: Phaser.Cameras.Scene2D.Camera): void {
    for (const chunk of this.chunks.values()) chunk.updateView(cam.worldView, this.animationFrame);
  }

  hasGroundAt(x: number, y: number): boolean {
    const size = WORLD_CONFIG.TILE_SIZE * WORLD_CONFIG.CHUNK_SIZE;
    return this.chunks.has(chunkKey(Math.floor(x / size), Math.floor(y / size)));
  }

  areSpawnChunksReady(spawns: SpawnGroup): boolean {
    const { SPAWN_CLEARANCE: radius, CHUNK_SIZE: size } = WORLD_CONFIG;
    for (const { tx, ty } of Object.values(spawns)) {
      for (let cy = Math.floor((ty - radius) / size); cy <= Math.floor((ty + radius) / size); cy++) {
        for (let cx = Math.floor((tx - radius) / size); cx <= Math.floor((tx + radius) / size); cx++) {
          if (!this.chunks.has(chunkKey(cx, cy))) return false;
        }
      }
    }
    return true;
  }
}
