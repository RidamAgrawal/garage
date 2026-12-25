import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createServer } from "vite";

test("scenery uses small bases, fades behind the player and keeps chopped trees across reloads", async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  const { Scenery } = await vite.ssrLoadModule("/src/world/Scenery.ts");
  const { TerrainType } = await vite.ssrLoadModule("/src/types/game.types.ts");
  const { AnimationAssets, AssetKeys } = await vite.ssrLoadModule("/src/constants/AssetKeys.ts");
  const sprites = new Map();
  let wood = 0;
  let target;
  const scene = {
    make: {
      zone: (config) => Object.assign(new EventEmitter(), config, {
        destroy() { this.emit("destroy"); },
      }),
    },
    add: {
      sprite(x, y, key) {
        const sprite = Object.assign(new EventEmitter(), {
          x, y, texture: { key }, alpha: 1, visible: true,
          width: AnimationAssets[key]?.frameWidth ?? 64,
          setScale() { return this; },
          setDisplayOrigin() { return this; },
          setDepth(depth) { this.depth = depth; return this; },
          setTexture(key) { this.texture.key = key; return this; },
          setAlpha(alpha) { this.alpha = alpha; },
          setAngle() {},
          stop() { return this; },
          play() { return this; },
          destroy() { sprites.delete(`${x},${y}`); },
        });
        if (key === AssetKeys.SPAWN_WOOD) wood++;
        else sprites.set(`${x},${y}`, sprite);
        return sprite;
      },
    },
    physics: { overlapRect: () => [{ gameObject: target }] },
    tweens: { add() {} },
    cameras: { main: { worldView: { left: -2048, top: -2048, right: 2048, bottom: 2048 } } },
  };
  const scenery = new Scenery(scene, { add() {} }, [{ x: 32, y: 32 }]);
  const load = () => scenery.populate(12345, -8, -8, 16, 16,
    (x, y) => y < 2 ? TerrainType.WATER : TerrainType.FLAT, []);
  let zones = load();
  const positions = [...sprites.keys()];
  assert.ok(zones.length > 0);
  for (const zone of zones) {
    assert.ok(zone.y > -384 && Math.hypot(zone.x - 32, zone.y - 32) >= 80);
    assert.ok(zone.height <= 16 && zone.width <= 40);
  }
  const spriteAt = (zone) => sprites.get(`${zone.x},${zone.y}`);
  const sword = { x: 0, y: 0, width: 30, height: 30 };
  for (const [pattern, swings] of [[/^tree-[12]$/, 3], [/^tree-[345]$/, 2]]) {
    target = zones.find((zone) => pattern.test(spriteAt(zone).texture.key));
    const sprite = spriteAt(target);
    const stump = sprite.texture.key.replace("tree-", "stump-");
    const body = { center: { x: target.x }, bottom: target.y - 12, halfWidth: 16 };
    scenery.update({ body }, 150);
    assert.ok(sprite.alpha > 0 && sprite.alpha < 1);
    body.bottom = target.y + 30;
    scenery.update({ body }, 150);
    assert.equal(sprite.alpha, 1);

    const before = wood;
    for (let i = 1; i < swings; i++) scenery.strike(sword);
    assert.match(sprite.texture.key, pattern);
    const index = zones.indexOf(target);
    for (const zone of zones) zone.destroy();
    assert.equal(sprites.size, 0);
    zones = load();
    assert.deepEqual([...sprites.keys()], positions);
    target = zones[index];
    scenery.strike(sword);
    assert.equal(spriteAt(target).texture.key, stump);
    scenery.strike(sword);
    assert.equal(wood, before + 1);
    for (const zone of zones) zone.destroy();
    zones = load();
    assert.equal(spriteAt(zones[index]).texture.key, stump);
  }
  scenery.destroy();
  assert.equal(sprites.size, 0);
});
