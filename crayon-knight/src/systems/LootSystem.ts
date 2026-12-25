import Phaser from "phaser";
import { AssetKeys } from "@/constants/AssetKeys";
import { EventKeys } from "@/constants/EventKeys";
import { EventBus } from "@/events/EventBus";
import { ENEMY_CONFIGS, LOOT_CONFIG } from "@/config/BalanceConfig";
import type { EnemyDiedPayload } from "@/types/combat.types";
import type { Player } from "@/entities/player/Player";
import { runState } from "@/state/RunState";

export class LootSystem {
  private scene?: Phaser.Scene;
  private player?: Player;
  private group?: Phaser.Physics.Arcade.Group;
  private overlap?: Phaser.Physics.Arcade.Collider;
  private expirations = new Map<
    Phaser.Physics.Arcade.Sprite,
    Phaser.Time.TimerEvent
  >();

  private onEnemyDied = (data: EnemyDiedPayload): void => {
    if (!this.scene || !this.player) return;

    const config = ENEMY_CONFIGS[data.type];
    const gold = Phaser.Math.Between(config.goldDrop.min, config.goldDrop.max);
    const skull = this.scene.add
      .sprite(data.x, data.y, AssetKeys.DEAD_IN)
      .setOrigin(0.5, 0.75)
      .setScale(0.5)
      .setDepth(data.y)
      .play(AssetKeys.DEAD_IN)
      .chain({ key: AssetKeys.DEAD_OUT, delay: 200 });
    skull.once(`animationcomplete-${AssetKeys.DEAD_OUT}`, () => {
      skull.destroy();
      if (!this.scene || gold <= 0) return;
      if (!this.spawn(AssetKeys.GOLD_COIN, data.x, data.y, gold)) {
        runState.addGold(gold);
      }
    });

    if (
      this.player.health.getCurrentHp() < this.player.health.getMaxHp() &&
      Math.random() < LOOT_CONFIG.MEAT_CHANCE
    ) {
      this.spawn(AssetKeys.MEAT_PICKUP, data.x, data.y, 0);
    }
  };

  init(scene: Phaser.Scene, player: Player): void {
    this.scene = scene;
    this.player = player;
    this.group = scene.physics.add.group({
      classType: Phaser.Physics.Arcade.Sprite,
      maxSize: LOOT_CONFIG.MAX_PICKUPS,
      allowGravity: false,
      immovable: true,
    });
    this.overlap = scene.physics.add.overlap(
      player,
      this.group,
      this.collect,
      undefined,
      this,
    );
    EventBus.on(EventKeys.ENEMY_DIED, this.onEnemyDied);
  }

  destroy(): void {
    EventBus.off(EventKeys.ENEMY_DIED, this.onEnemyDied);
    this.overlap?.destroy();
    for (const timer of this.expirations.values()) timer.remove(false);
    this.expirations.clear();
    this.group?.destroy(true);
    this.scene = undefined;
    this.player = undefined;
  }

  private spawn(key: string, x: number, y: number, amount: number): boolean {
    if (!this.scene || !this.group) return false;

    const spawnX =
      x + Phaser.Math.Between(-LOOT_CONFIG.SCATTER_PX, LOOT_CONFIG.SCATTER_PX);
    const spawnY =
      y + Phaser.Math.Between(-LOOT_CONFIG.SCATTER_PX, LOOT_CONFIG.SCATTER_PX);
    const pickup = this.group.get(
      spawnX,
      spawnY,
      key,
    ) as Phaser.Physics.Arcade.Sprite | null;
    if (!pickup) return false;

    // Both pickups settle at (64, 80) in their 128px frames.
    pickup.setTexture(key).setScale(0.5).setOrigin(0.5, 0.625);
    pickup.setDepth(spawnY);
    pickup.setActive(true).setVisible(true);
    pickup.setData("amount", amount);

    const body = pickup.body as Phaser.Physics.Arcade.Body;
    body.enable = true;
    body.reset(spawnX, spawnY);
    body.setAllowGravity(false);
    body.setImmovable(true);
    const radius = key === AssetKeys.GOLD_COIN ? 16 : 18;
    body.setCircle(
      radius,
      pickup.displayOriginX - radius,
      pickup.displayOriginY - radius,
    );
    body.updateFromGameObject();

    pickup.play(key);
    this.expirations.set(
      pickup,
      this.scene.time.delayedCall(LOOT_CONFIG.DESPAWN_MS, () =>
        this.release(pickup),
      ),
    );
    return true;
  }

  private collect: Phaser.Types.Physics.Arcade.ArcadePhysicsCallback = (
    _player,
    object,
  ): void => {
    const pickup = object as Phaser.Physics.Arcade.Sprite;
    if (!pickup.body?.enable || !this.player) return;

    if (pickup.texture.key === AssetKeys.MEAT_PICKUP) {
      this.player.health.heal(LOOT_CONFIG.MEAT_HEAL);
    } else {
      runState.addGold(pickup.getData("amount") as number);
    }
    EventBus.emit(EventKeys.SFX_PLAY, AssetKeys.SFX_PICKUP);
    if (pickup.anims.isPlaying) {
      // Award immediately on contact, even if the pickup is still appearing.
      pickup.disableBody();
      pickup.once("animationcomplete", () => this.release(pickup));
      return;
    }
    this.release(pickup);
  };

  private release(pickup: Phaser.Physics.Arcade.Sprite): void {
    this.expirations.get(pickup)?.remove(false);
    this.expirations.delete(pickup);
    pickup.disableBody(true, true);
  }
}
