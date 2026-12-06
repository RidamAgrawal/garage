import Phaser from "phaser";
import type { ProgressBar } from "@/ui/primitives/ProgressBar";

type HealthOwner = Phaser.GameObjects.GameObject & {
  active: boolean;
  displayHeight: number;
  getTopCenter(): { x: number; y: number };
  health: { getCurrentHp(): number; getMaxHp(): number };
};

export class EnemyBarBinder {
  private readonly sync = (): void => {
    this.bar.setVisible(this.enemy.active);
    if (!this.enemy.active) return;
    const top = this.enemy.getTopCenter();
    this.bar.setPosition(
      top.x - this.width / 2,
      top.y + this.enemy.displayHeight * this.headTop - 6,
    );
    this.bar.setProps({
      value: this.enemy.health.getCurrentHp(),
      max: this.enemy.health.getMaxHp(),
    });
  };

  constructor(
    private enemy: HealthOwner,
    private bar: ProgressBar,
    private width = 67,
    private headTop = 0.2,
  ) {
    bar.setScale(0.35, 1).setDepth(30);
    enemy.scene.events.on("postupdate", this.sync);
    enemy.once("destroy", this.destroy, this);
    this.sync();
  }

  destroy(): void {
    this.enemy.scene?.events.off("postupdate", this.sync);
    this.enemy.off("destroy", this.destroy, this);
    this.bar.destroy();
  }
}
