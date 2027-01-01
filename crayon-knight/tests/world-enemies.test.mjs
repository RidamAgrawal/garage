import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createServer } from "vite";

test("chunk reloads remember partial and complete defeats until the run ends", async (t) => {
  const vite = await createServer({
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
            ? 'export default { Cameras: { Scene2D: { Events: { FOLLOW_UPDATE: "followupdate" } } }, GameObjects: { Events: { DESTROY: "destroy" } } };'
            : undefined,
      },
    ],
  });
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
    await t.test(
      "spawn roles across a chunk boundary share the enemy exclusion center",
      async () => {
        const { TerrainSampler } = await vite.ssrLoadModule(
          "/src/world/TerrainSampler.ts",
        );
        const spawns = new TerrainSampler(4).findSafeSpawns(["host", "guest"]);
        for (const role of ["host", "guest"]) {
          const local = new WorldManager();
          const { spawn } = local.init(scene, 4, spawns, role);
          const { x, y } = spawns[role];
          assert.deepEqual(spawn, { x, y });
          assert.equal(local.playerChunkY, role === "host" ? -1 : 0);
          assert.deepEqual(local.spawnTile, spawns.host);
          assert.equal(local.areSpawnChunksReady(spawns), false);
          local.buildChunk(2, 2);
          local.buildChunk(-1, local.playerChunkY);
          assert.equal(local.areSpawnChunksReady(spawns), false);
          local.buildChunk(-1, role === "host" ? 0 : -1);
          assert.equal(local.areSpawnChunksReady(spawns), true);
          local.destroy();
        }
      },
    );
    await t.test(
      "spawn clearance needs colliders beyond the spawn chunk",
      () => {
        const local = new WorldManager();
        const spawns = { host: { tx: 14, ty: 2 }, guest: { tx: 15, ty: 2 } };
        local.init(scene, 4);
        local.buildChunk(0, 0);
        assert.equal(local.areSpawnChunksReady(spawns), false);
        local.buildChunk(1, 0);
        assert.equal(local.areSpawnChunksReady(spawns), true);
        local.destroy();
      },
    );
    await t.test(
      "distant guest colliders stay loaded when the host changes regions",
      () => {
        const local = new WorldManager();
        local.init(scene, 12345);
        const guest = { x: -10 * size - 1, y: 15 * size };
        assert.equal(local.hasGroundAt(guest.x, guest.y), false);
        for (let i = 0; i < 40; i++) local.update(i, 32, 32, [guest]);
        for (const dx of [-size, 0, size])
          for (const dy of [-size, 0, size])
            assert.equal(local.hasGroundAt(guest.x + dx, guest.y + dy), true);
        local.update(41, 20 * size, 0, [guest]);
        assert.equal(local.hasGroundAt(guest.x, guest.y), true);
        assert.equal(local.hasGroundAt(0, 0), false);
        local.update(42, 20 * size, 0, []);
        assert.equal(local.hasGroundAt(guest.x, guest.y), false);
        local.destroy();
      },
    );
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
