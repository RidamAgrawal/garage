import { GoldDisplay } from "@/ui/components/GoldDisplay";

/** Compatibility wrapper; HudController owns EventBus subscriptions. */
export class GoldCounter extends GoldDisplay {
  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
  }

  public updateGold(amount: number): void {
    this.setProps({ amount });
  }
}
