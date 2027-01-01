import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

test("seeded terrain agrees across signed chunk halos and unloaded point queries", async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    appType: "custom",
  });
  try {
    const { TerrainSampler } = await vite.ssrLoadModule("/src/world/TerrainSampler.ts");
    const { PerlinNoise } = await vite.ssrLoadModule("/src/world/PerlinNoise.ts");
    const { BIOME_TILESET_KEYS, SAND_BIOME, WORLD_CONFIG } =
      await vite.ssrLoadModule("/src/world/WorldConfig.ts");
    const { TerrainType } = await vite.ssrLoadModule("/src/types/game.types.ts");
    const { CHUNK_SIZE: size, TILE_SIZE: tile } = WORLD_CONFIG;
    await t.test("safe pairs are deterministic and preserve the solo spawn", () => {
      for (const [seed, solo, host, guest] of [
        [0, [-3, -3], [-3, -3], [-2, -3]],
        [4, [-3, -1], [-3, -1], [-3, 0]],
        [12345, [3, 2], [-4, -1], [-5, -1]],
      ]) {
        const terrain = new TerrainSampler(seed);
        const pair = terrain.findSafeSpawns(["host", "guest"]);
        assert.deepEqual(pair, new TerrainSampler(seed).findSafeSpawns(["host", "guest"]));
        const point = ([tx, ty]) => ({ tx, ty, x: (tx + 0.5) * tile, y: (ty + 0.5) * tile });
        assert.deepEqual(terrain.findSafeSpawn(), point(solo));
        assert.deepEqual(pair, { host: point(host), guest: point(guest) });
        for (const { tx, ty } of [pair.host, pair.guest]) {
          assert.ok(terrain.fillTerrain(tx - 1, ty - 1, 3, 3).every(v => v === TerrainType.FLAT));
        }
      }
    });

    await t.test("rooms get distinct, deterministic clearings even with empty seats", () => {
      const roles = ["host", "guest", "guest2", "guest3", "guest4"];
      const terrain = new TerrainSampler(12345);
      assert.equal(terrain.findSafeSpawns(["host"]), null);
      assert.equal(terrain.findSafeSpawns(["host", "guest", "guest"]), null);
      for (const seats of [roles.slice(0, 3), roles.slice(0, 4), roles, ["host", "guest4", "guest"]]) {
        const group = terrain.findSafeSpawns(seats);
        assert.deepEqual(Object.keys(group), seats);
        assert.deepEqual(group, new TerrainSampler(12345).findSafeSpawns(seats));
        const points = Object.values(group);
        assert.equal(new Set(points.map(p => [p.tx, p.ty].join())).size, seats.length);
        for (const { tx, ty } of points)
          assert.ok(terrain.fillTerrain(tx - 1, ty - 1, 3, 3).every(v => v === TerrainType.FLAT));
      }
    });

    await t.test("spawn search stops at the radius even when only one tile fits", () => {
      const terrain = new TerrainSampler(0, { ...WORLD_CONFIG, SPAWN_SEARCH_RADIUS: 0 });
      terrain.terrainAtTile = () => TerrainType.FLAT;
      assert.ok(terrain.findSafeSpawn());
      assert.equal(terrain.findSafeSpawns(["host", "guest"]), null);
      terrain.terrainAtTile = () => TerrainType.WATER;
      assert.equal(terrain.findSafeSpawn(), null);
      assert.equal(terrain.findSafeSpawns(["host", "guest"]), null);
    });

    const sampler = new TerrainSampler(12345);
    const noise = new PerlinNoise(sampler.seed);

    const offsets = [256, 2 ** 32, -(2 ** 32)];
    const sample = (x) => [0.17, 0.43, 0.72].map((dx) => noise.noise2(x + dx, -0.3));
    for (const offset of offsets) {
      assert.notDeepEqual(sample(offset), sample(0));
    }

    assert.deepEqual(BIOME_TILESET_KEYS.slice(-2), ["Tilemap_color6", "Tilemap_color7"]);
    assert.equal(BIOME_TILESET_KEYS[SAND_BIOME], "Tilemap_color7");
    const terrain = sampler.fillTerrain(-144, -144, 288, 288);
    const biomes = sampler.fillBiomes(-144, -144, 288, 288);
    const flatBiomes = biomes.filter((_, i) => terrain[i] === TerrainType.FLAT);
    assert.deepEqual(new Set(flatBiomes), new Set(BIOME_TILESET_KEYS.keys()));

    const cached = new TerrainSampler(sampler.seed);
    const sampleTile = cached.terrainAtTile;
    let lookups = 0;
    cached.terrainAtTile = (x, y) => {
      lookups++;
      return sampleTile(x, y);
    };
    for (const x0 of [-size - 1, -1, size - 1]) {
      const span = size + 2;
      const halo = sampler.fillTerrain(x0, -1, span, span);
      lookups = 0;
      const biomes = cached.fillBiomes(x0, -1, span, span, halo);
      assert.ok(lookups <= 4 * span, "only neighbors outside the halo need terrain samples");
      for (let y = 0; y < span; y++) {
        for (let x = 0; x < span; x++) {
          const worldX = (x0 + x + 0.5) * tile;
          const worldY = (y - 0.5) * tile;
          const { terrain, biome, rawHeight } = sampler.terrainAt(worldX, worldY);
          assert.ok(rawHeight >= 0 && rawHeight <= 1);
          assert.equal(terrain, sampler.terrainAtWorld(worldX, worldY));
          assert.equal(terrain, halo[y * span + x]);
          assert.equal(biome, biomes[y * span + x]);
        }
      }
    }

    const spawn = sampler.findSafeSpawn();
    assert.deepEqual(spawn, new TerrainSampler(sampler.seed).findSafeSpawn());
    assert.ok(spawn);
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        assert.equal(sampler.terrainAtTile(spawn.tx + x, spawn.ty + y), TerrainType.FLAT);
      }
    }

    let foundBeach = false;
    let foundInlandSand = false;
    for (let dy = -size; dy <= size; dy++) {
      for (let dx = -size; dx <= size; dx++) {
        const x = spawn.tx + dx;
        const y = spawn.ty + dy;
        if (sampler.terrainAtTile(x, y) !== TerrainType.FLAT) continue;

        const nextToWater = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(
          ([ox, oy]) => sampler.terrainAtTile(x + ox, y + oy) === TerrainType.WATER,
        );
        const biome = sampler.biomeAtTile(x, y);
        if (nextToWater) {
          assert.equal(biome, SAND_BIOME, `Beach tile at ${x}, ${y}`);
          foundBeach = true;
        } else if (
          biome === SAND_BIOME &&
          !sampler.fillTerrain(x - 2, y - 2, 5, 5).includes(TerrainType.WATER)
        ) {
          foundInlandSand = true;
        }
      }
    }
    assert.ok(foundBeach && foundInlandSand, "Seed has beach and inland sand within 16 tiles of spawn");
  } finally {
    await vite.close();
  }
});
