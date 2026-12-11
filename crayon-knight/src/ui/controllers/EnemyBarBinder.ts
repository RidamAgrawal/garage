import Phaser from "phaser";
import { DEPTH } from "@/config/DepthConfig";
import type { ProgressBar } from "@/ui/primitives/ProgressBar";

type HealthOwner = Phaser.GameObjects.GameObject & {
  active: boolean;
  displayHeight: number;
  getTopCenter(out: Phaser.Math.Vector2): { x: number; y: number };
  health: { getCurrentHp(): number; getMaxHp(): number };
};

export class EnemyBarBinder {
  private readonly top = new Phaser.Math.Vector2();

  private readonly sync = (camera: Phaser.Cameras.Scene2D.Camera): void => {
    const top = this.enemy.getTopCenter(this.top);
    const x = top.x - this.width / 2;
    const y = top.y + this.enemy.displayHeight * this.headTop - 6;
    const view = camera.worldView;
    const props = this.bar.getProps();
    const visible =
      this.enemy.active &&
      x < view.right && x + this.bar.displayWidth > view.left &&
      y - props.height / 2 < view.bottom && y + props.height / 2 > view.top;
    this.bar.setVisible(visible);
    if (!visible) return;
    this.bar.setPosition(x, y);
    const value = this.enemy.health.getCurrentHp();
    const max = this.enemy.health.getMaxHp();
    if (value !== props.value || max !== props.max) this.bar.setProps({ value, max });
  };

  constructor(
    private enemy: HealthOwner,
    private bar: ProgressBar,
    private width = 67,
    private headTop = 0.2,
  ) {
    bar.setScale(0.35, 1).setDepth(DEPTH.OVERLAY);
    enemy.scene.cameras.main.on(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.sync);
    enemy.once("destroy", this.destroy, this);
  }

  destroy(): void {
    this.enemy.scene?.cameras.main?.off(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.sync);
    this.enemy.off("destroy", this.destroy, this);
    this.bar.destroy();
  }
}
