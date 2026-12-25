import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createServer } from "vite";

test("pursuit clears a thin cliff and nearby enemies without cutting corners", async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  const { chooseHeading } = await vite.ssrLoadModule(
    "/src/entities/enemies/ContextSteering.ts",
  );
  const center = { x: 60, y: 0 };
  for (const obstacle of [
    { center, halfWidth: 1, halfHeight: 40, immovable: true },
    { center, halfWidth: 16, halfHeight: 16, immovable: false },
  ]) {
    const body = {
      center: { x: 0, y: 0 },
      halfWidth: 16,
      halfHeight: 16,
      velocity: { x: 0, y: 0 },
      speed: 0,
    };
    for (let i = 0; i < 240; i++) {
      const { x, y } = body.center;
      const distance = Math.hypot(160 - x, y);
      if (distance < 1) break;
      const goal = { x: (160 - x) / distance, y: -y / distance };
      body.velocity = chooseHeading(body, goal, [obstacle]);
      body.speed = Math.hypot(body.velocity.x, body.velocity.y);
      body.center.x += body.velocity.x;
      body.center.y += body.velocity.y;
      if (obstacle.immovable) {
        assert.ok(Math.abs(x - 60) >= 17 || Math.abs(y) >= 56);
      } else {
        assert.ok(Math.hypot(x - 60, y) >= 32);
      }
    }
    assert.ok(Math.hypot(160 - body.center.x, body.center.y) < 1);
  }
});

function createWorldServer() {
  return createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    ssr: { noExternal: ["phaser"] },
    appType: "custom",
    plugins: [
      {
        name: "phaser-events-for-world-test",
        enforce: "pre",
        resolveId: (id) =>
          id === "phaser" ? "\0phaser-world-test" : undefined,
        load: (id) =>
          id === "\0phaser-world-test"
            ? 'export default { Math: { Vector2: class {} }, Cameras: { Scene2D: { Events: { FOLLOW_UPDATE: "followupdate" } } }, GameObjects: { Events: { DESTROY: "destroy" } } };'
            : undefined,
      },
    ],
  });
}

test("seeded chunks spawn the land roster with six ranged attackers and one explosive barrel", async (t) => {
  const vite = await createWorldServer();
  t.after(() => vite.close());
  const { TerrainChunk } = await vite.ssrLoadModule("/src/world/TerrainChunk.ts");
  const { TerrainSampler } = await vite.ssrLoadModule("/src/world/TerrainSampler.ts");
  const { WORLD_CONFIG } = await vite.ssrLoadModule("/src/world/WorldConfig.ts");
  const { TerrainType } = await vite.ssrLoadModule("/src/types/game.types.ts");
  const { ENEMY_CONFIGS } = await vite.ssrLoadModule("/src/config/BalanceConfig.ts");
  const { AnimationAssets } = await vite.ssrLoadModule("/src/constants/AssetKeys.ts");
  const sampler = new TerrainSampler(12345);
  const spawnTile = sampler.findSafeSpawn();
  const { CHUNK_SIZE, TILE_SIZE, ENEMY } = WORLD_CONFIG;
  const seen = new Set();
  for (let cy = -10; cy <= 10; cy++) {
    for (let cx = -10; cx <= 10; cx++) {
      const chunk = new TerrainChunk({ sampler, spawnTile }, cx, cy);
      const tx = cx * CHUNK_SIZE;
      const ty = cy * CHUNK_SIZE;
      const at = (x, y) => sampler.terrainAtTile(tx + x, ty + y);
      chunk.generateEnemySpawns(at, tx, ty);
      const spawns = chunk.enemySpawns;
      assert.equal(new Set(spawns.map((s) => s.type)).size, spawns.length);
      for (const { x, y, type } of spawns) {
        const tier = ENEMY.TIERS.find((tier) => tier.types.includes(type));
        assert.ok(Math.max(Math.abs(cx), Math.abs(cy)) >= tier.minChunkDistance);
        assert.ok(Math.hypot(x - spawnTile.x, y - spawnTile.y) >= ENEMY.SAFE_RADIUS_TILES * TILE_SIZE);
        assert.equal(sampler.terrainAtWorld(x, y), tier.elevatedOnly ? TerrainType.ELEVATED : TerrainType.FLAT);
        seen.add(type);
      }
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(ENEMY_CONFIGS)));
  assert.equal(seen.size, 25);
  assert.ok(seen.has("torchgoblin"));
  const ranged = new Set(["gnoll", "tnt", "shaman", "slinger", "harpoonfish", "bombfish"]);
  const bone = AnimationAssets[ENEMY_CONFIGS.gnoll.projectile.animKey];
  assert.equal(bone.path, "assets/Particle FX/bone.png");
  assert.equal(bone.end - bone.start + 1, 4);
  for (const type of seen) {
    const config = ENEMY_CONFIGS[type];
    const prefix = config.animPrefix ?? type;
    assert.ok(config.attackRange > 0, type);
    const mode = type === "barrel" ? "self-destruct" : ranged.has(type) ? "ranged" : "melee";
    assert.equal(config.attackMode, mode, type);
    assert.equal(!!config.projectile, ranged.has(type), type);
    if (config.projectile) assert.ok(AnimationAssets[config.projectile.animKey]);
    for (const state of ["idle", "run", "attack"]) {
      const asset = AnimationAssets[`${prefix}-${state}`];
      assert.doesNotMatch(asset.path, /Horse|Paddle|Rowing|_Sea/);
      assert.equal(asset.repeat, state === "attack" ? 0 : -1);
      if (asset.textureKey) assert.equal(AnimationAssets[asset.textureKey].path, asset.path);
    }
  }
});

test("a barrel needs an uninterrupted fuse and stops ticking when unloaded", async (t) => {
  const vite = await createWorldServer();
  t.after(() => vite.close());
  const { StateMachine } = await vite.ssrLoadModule("/src/fsm/StateMachine.ts");
  const { FuseState } = await vite.ssrLoadModule("/src/fsm/states/FuseState.ts");
  const { BARREL_CONFIG, ENEMY_CONFIGS } = await vite.ssrLoadModule("/src/config/BalanceConfig.ts");
  const { FUSE_MS, EXPLODE_RADIUS } = BARREL_CONFIG;
  const fsm = new StateMachine();
  let distance = ENEMY_CONFIGS.barrel.attackRange;
  let blasts = 0;
  const barrel = {
    fsm,
    animPrefix: "barrel",
    movement: { stop() {} },
    play(anim) {
      assert.deepEqual(anim, { key: "barrel-attack", repeat: -1 });
    },
    isPlayerInRange: (range) => distance <= range,
    detonate() {
      blasts++;
      fsm.stop();
    },
  };
  fsm.addState("attack", new FuseState(barrel)).addState("chase", {});
  fsm.transition("attack");
  fsm.update(0, FUSE_MS - 1);
  distance = EXPLODE_RADIUS + 1;
  fsm.update(0, 1);
  assert.ok(fsm.isInState("chase"));
  distance = ENEMY_CONFIGS.barrel.attackRange;
  fsm.transition("attack");
  fsm.update(0, FUSE_MS - 1);
  assert.equal(blasts, 0);
  fsm.update(0, 1);
  fsm.update(0, FUSE_MS);
  assert.equal(blasts, 1);
  fsm.transition("attack");
  fsm.stop();
  fsm.update(0, FUSE_MS);
  assert.equal(blasts, 1);
});

test("chunk reloads remember partial and complete defeats until the run ends", async (t) => {
  const vite = await createWorldServer();
  try {
    const { WorldManager } = await vite.ssrLoadModule(
      "/src/world/WorldManager.ts",
    );
    const { TerrainChunk } = await vite.ssrLoadModule(
      "/src/world/TerrainChunk.ts",
    );
    const { WORLD_CONFIG } = await vite.ssrLoadModule(
      "/src/world/WorldConfig.ts",
    );
    const { EnemyType } = await vite.ssrLoadModule("/src/types/game.types.ts");
    const size = WORLD_CONFIG.CHUNK_SIZE * WORLD_CONFIG.TILE_SIZE;
    const spawnX = [size + 32, size + 96];
    // Replace tilemap construction with a two-enemy fixture. The world still streams it normally.
    t.mock.method(TerrainChunk.prototype, "build", function () {
      if (this.cx === 1 && this.cy === 0) {
        this.enemySpawns.push(
          ...spawnX.map((x, index) => ({
            x,
            y: 32,
            index,
            type: EnemyType.SLIME,
          })),
        );
      }
    });

    const alive = new Map();
    const spawner = {
      spawnEnemyAt(x) {
        assert.ok(!alive.has(x), "duplicate spawn");
        const enemy = new EventEmitter();
        let defeated = false;
        enemy.health = { isDead: () => defeated };
        enemy.destroy = () => {
          alive.delete(x);
          enemy.emit("destroy");
        };
        enemy.defeat = () => {
          defeated = true;
          enemy.destroy();
        };
        alive.set(x, enemy);
        return enemy;
      },
    };
    const scene = {
      textures: { exists: () => true },
      physics: { add: { staticGroup: () => ({ destroy() {} }) } },
      cameras: {
        main: Object.assign(new EventEmitter(), { setBackgroundColor() {} }),
      },
    };
    const world = new WorldManager();
    const startRun = () => {
      world.init(scene, 12345);
      world.attachSpawner(spawner);
      world.update(0, size + 32, 32);
    };
    const reload = () => {
      const farX = (WORLD_CONFIG.UNLOAD_RADIUS + 2) * size;
      world.update(1, farX, 32);
      assert.equal(alive.size, 0, "old chunk unloaded");
      world.update(2, size + 32, 32);
    };

    startRun();
    assert.deepEqual([...alive.keys()], spawnX);
    alive.get(spawnX[0]).defeat();
    reload();
    assert.deepEqual([...alive.keys()], [spawnX[1]]);
    assert.equal(world.isChunkCleared(1, 0), false);

    alive.get(spawnX[1]).defeat();
    assert.equal(world.isChunkCleared(1, 0), true);
    reload();
    assert.equal(alive.size, 0);

    world.destroy();
    startRun();
    assert.equal(world.isChunkCleared(1, 0), false);
    assert.deepEqual([...alive.keys()], spawnX);
    alive.get(spawnX[0]).defeat();
    world.destroy();
    startRun();
    assert.deepEqual(
      [...alive.keys()],
      spawnX,
      "fresh run also resets partial defeats",
    );
    world.destroy();
  } finally {
    await vite.close();
  }
});

test("stopping an active hurt state cancels both scheduled callbacks", async () => {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
  });
  try {
    const { StateMachine } = await vite.ssrLoadModule(
      "/src/fsm/StateMachine.ts",
    );
    const { HurtState } = await vite.ssrLoadModule(
      "/src/fsm/states/HurtState.ts",
    );
    const pending = new Map();
    const fsm = new StateMachine();
    const actor = {
      active: true,
      fsm,
      scene: {
        anims: { exists: () => false },
        time: {
          delayedCall(delay, callback) {
            pending.set(delay, callback);
            return { remove: () => pending.delete(delay) };
          },
        },
      },
      play() {},
      setTint() {},
      clearTint() {},
    };
    fsm.addState("hurt", new HurtState(actor));
    fsm.transition("hurt");
    assert.deepEqual([...pending.keys()], [150, 300]);
    fsm.stop();
    assert.equal(pending.size, 0);
    assert.equal(fsm.isInState("hurt"), false);
  } finally {
    await vite.close();
  }
});
