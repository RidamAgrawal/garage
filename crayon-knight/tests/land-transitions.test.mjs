import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

test("each flat join has one owner, including diagonals and three-material corners", async () => {
  const vite = await createServer({ server: { middlewareMode: true, ws: false, watch: null }, appType: "custom" });
  try {
    const { collectLandMasks, landTransitionFrame } = await vite.ssrLoadModule("/src/world/LandTransitions.ts");
    const { TerrainType } = await vite.ssrLoadModule("/src/types/game.types.ts");
    const { BIOME_TILESET_KEYS } = await vite.ssrLoadModule("/src/world/WorldConfig.ts");
    const terrain = new Uint8Array(9).fill(TerrainType.FLAT);
    const biomes = new Uint8Array(9);
    const masks = new Uint8Array(BIOME_TILESET_KEYS.length);
    const collect = () => collectLandMasks(terrain, biomes, 4, 3, masks);
    for (let a = 0; a < masks.length; a++) {
      for (let b = 0; b < masks.length; b++) {
        biomes.fill(a);
        biomes[5] = b;
        collect();
        const expected = new Uint8Array(masks.length);
        if (b > a) expected[b] = 4; // east
        assert.deepEqual(masks, expected);
      }
    }

    biomes.fill(1);
    biomes[1] = 5; // north
    biomes[2] = 6; // northeast
    collect();
    assert.equal(masks[5], 1);
    assert.equal(masks[6], 2);
    assert.notEqual(landTransitionFrame(6, 2), landTransitionFrame(6, 0));
    assert.equal(landTransitionFrame(6, 1 | 2), landTransitionFrame(6, 1));
    assert.notEqual(landTransitionFrame(5, 1), landTransitionFrame(6, 1));

    terrain[1] = TerrainType.WATER;
    collect();
    assert.equal(masks[6], 0, "diagonal corner crossing the shoreline");
    terrain[2] = TerrainType.ELEVATED;
    collect();
    assert.ok(masks.every(value => value === 0));
    terrain[2] = TerrainType.FLAT;
    terrain[4] = TerrainType.WATER;
    collect();
    assert.ok(masks.every(value => value === 0));
  } finally {
    await vite.close();
  }
});
