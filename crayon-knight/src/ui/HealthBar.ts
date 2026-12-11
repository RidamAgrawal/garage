import Phaser from "phaser";
import { ProgressBar } from "@/ui/primitives/ProgressBar";

/** Compatibility wrapper; health ownership and event wiring live in controllers. */
export class HealthBar extends ProgressBar {
  constructor(
    scene: Phaser.Scene,
    kind: "big" | "small",
    x: number,
    y: number,
  ) {
    super(scene, x, y, {
      value: 1,
      max: 1,
      width: kind === "big" ? 192 : 67,
      height: kind === "big" ? 32 : 18,
      fillColor: 0xd94b4b,
    });
  }

  public setFraction(fraction: number): void {
    this.setProps({ value: Phaser.Math.Clamp(fraction, 0, 1), max: 1 });
  }
}
