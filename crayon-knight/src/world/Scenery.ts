import type Phaser from "phaser";
import { AssetKeys } from "@/constants/AssetKeys";
import type { Player } from "@/entities/player/Player";
import { TerrainType, type Vector2 } from "@/types/game.types";
import { hash2 } from "./PerlinNoise";
import { WORLD_CONFIG } from "./WorldConfig";

// Anchor each sprite at its painted roots. Only the footprint is solid.
const trees = [
  { root: 226, top: 51, width: 120, base: 30, stump: 225, hits: 3 },
  { root: 232, top: 5, width: 106, base: 28, stump: 232, hits: 3 },
  { root: 158, top: 23, width: 90, base: 18, stump: 222, hits: 2 },
  { root: 158, top: 46, width: 80, base: 18, stump: 220, hits: 2 },
  { root: 166, top: 4, width: 110, base: 24, stump: 166, hits: 2 },
];
const bushes = [
  { root: 70, top: 33, width: 67, base: 32 },
  { root: 68, top: 42, width: 46, base: 24 },
  { root: 73, top: 25, width: 80, base: 38 },
  { root: 70, top: 37, width: 46, base: 24 },
];
const rocks = [
  { root: 44, top: 25, width: 32, base: 22 },
  { root: 45, top: 17, width: 50, base: 34 },
  { root: 45, top: 23, width: 39, base: 26 },
  { root: 46, top: 14, width: 59, base: 40 },
];

type Prop = {
  sprite: Phaser.GameObjects.Sprite;
  halfWidth: number;
  height: number;
  tree?: (typeof trees)[number];
};

export function sceneryAt(seed: number, tx: number, ty: number) {
  // A local minimum keeps adjacent bases apart, even across chunk seams.
  const scenerySeed = seed ^ 0x58a43b;
  const roll = hash2(scenerySeed, tx, ty);
  if (roll / 2 ** 32 >= 0.28) return;
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    if (hash2(scenerySeed, tx + dx, ty + dy) < roll) return;
  }
  const pick = roll % 10;
  const kind = pick < 5 ? "tree" : pick < 8 ? "bush" : "rock";
  const variants = kind === "tree" ? trees : kind === "bush" ? bushes : rocks;
  const index = (roll >>> 8) % variants.length;
  return {
    kind,
    key: `${kind}-${index + 1}`,
    style: variants[index],
    tree: kind === "tree" ? trees[index] : undefined,
    dx: ((roll >>> 12) % 17) - 8,
    dy: ((roll >>> 20) % 17) - 8,
  };
}

export class Scenery {
  private readonly props = new Map<Phaser.GameObjects.Zone, Prop>();
  private readonly hits = new Map<string, number>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly boundaries: Phaser.Physics.Arcade.StaticGroup,
    private readonly reserved: Vector2[],
  ) {}

  populate(
    seed: number, tx0: number, ty0: number, width: number, height: number,
    at: (x: number, y: number) => TerrainType,
    enemies: readonly Vector2[],
  ): Phaser.GameObjects.Zone[] {
    const zones: Phaser.GameObjects.Zone[] = [];
    const ts = WORLD_CONFIG.TILE_SIZE;
    const avoid = [...this.reserved, ...enemies];
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const tx = tx0 + col, ty = ty0 + row;
        const choice = sceneryAt(seed, tx, ty);
        if (!choice) continue;
        const terrain = at(col, row);
        if (terrain === TerrainType.WATER ||
            (terrain === TerrainType.FLAT && at(col, row - 1) === TerrainType.ELEVATED)) continue;
        const x = (tx + 0.5) * ts + choice.dx;
        const y = (ty + 0.5) * ts + choice.dy;
        if (avoid.some((p) => Math.hypot(x - p.x, y - p.y) < 80)) continue;

        const { kind, key, style } = choice;
        const zone = this.scene.make.zone({ x, y, width: style.base, height: 14 });
        this.boundaries.add(zone);
        zones.push(zone);
        const scale = kind === "tree" ? 0.7 : kind === "bush" ? 0.8 : 1;
        const sprite = this.scene.add.sprite(x, y, key);
        sprite.setScale(scale)
          .setDisplayOrigin(sprite.width / 2, style.root)
          .setDepth(y + zone.height / 2);
        const prop: Prop = {
          sprite,
          halfWidth: style.width * scale / 2,
          height: (style.root - style.top) * scale,
          tree: choice.tree,
        };
        if (prop.tree && this.hits.get(`${x},${y}`) === prop.tree.hits) {
          this.showStump(prop, prop.tree);
        } else if (kind !== "rock") {
          sprite.play(key);
        }
        this.props.set(zone, prop);
        zone.once("destroy", () => {
          this.props.delete(zone);
          sprite.destroy();
        });
      }
    }
    return zones;
  }

  // Query the sword once per swing, regardless of how many physics ticks it lasts.
  strike(sword: Phaser.GameObjects.Zone): void {
    const bodies = this.scene.physics.overlapRect(
      sword.x - sword.width / 2, sword.y - sword.height / 2,
      sword.width, sword.height, false, true,
    );
    for (const body of bodies) {
      const prop = this.props.get(body.gameObject as Phaser.GameObjects.Zone);
      if (!prop) continue;
      const { sprite, tree } = prop;
      if (tree) {
        const key = `${sprite.x},${sprite.y}`;
        const hits = (this.hits.get(key) ?? 0) + 1;
        this.hits.set(key, hits);
        if (hits >= tree.hits) {
          this.showStump(prop, tree);
          const wood = this.scene.add.sprite(sprite.x, sprite.y - 12, AssetKeys.SPAWN_WOOD)
            .setScale(0.75).setDepth(sprite.depth + 1).play(AssetKeys.SPAWN_WOOD);
          wood.once("animationcomplete", () => wood.destroy());
          continue;
        }
      }
      this.scene.tweens.add({
        targets: sprite, angle: sword.x < sprite.x ? 5 : -5, duration: 65, yoyo: true,
      });
    }
  }

  private showStump(prop: Prop, tree: (typeof trees)[number]): void {
    const sprite = prop.sprite;
    sprite.stop().setTexture(sprite.texture.key.replace("tree-", "stump-"));
    sprite.setDisplayOrigin(96, tree.stump).setAngle(0);
    prop.halfWidth = tree.base / 2;
    prop.height = 18;
    prop.tree = undefined;
  }

  destroy(): void {
    for (const zone of this.props.keys()) zone.destroy();
    this.hits.clear();
  }

  update(player: Player, delta: number): void {
    const body = player.body;
    if (!body) return;
    const view = this.scene.cameras.main.worldView;
    const feet = body.bottom - (player.elevation?.z ?? 0);
    for (const { sprite, halfWidth, height } of this.props.values()) {
      const visible = sprite.x + halfWidth >= view.left && sprite.x - halfWidth <= view.right &&
        sprite.y + 18 >= view.top && sprite.y - height <= view.bottom;
      if (visible !== sprite.visible) sprite.setVisible(visible).setActive(visible);
      if (!visible) continue;
      const behind = body.bottom < sprite.depth && feet > sprite.y - height &&
        Math.abs(body.center.x - sprite.x) < halfWidth + body.halfWidth;
      const step = delta / 220;
      if (behind && sprite.alpha > 0.45) sprite.setAlpha(Math.max(0.45, sprite.alpha - step));
      if (!behind && sprite.alpha < 1) sprite.setAlpha(Math.min(1, sprite.alpha + step));
    }
  }
}
