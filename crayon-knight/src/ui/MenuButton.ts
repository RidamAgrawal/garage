import { Button } from "@/ui/primitives/Button";

/** Compatibility wrapper that exposes the presentational button's local click event. */
export class MenuButton extends Button {
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    label: string,
    onClick?: () => void,
    width = 320,
    height = 64,
  ) {
    super(scene, x, y, { label, width, height });
    if (onClick) this.on("click", onClick);
  }
}
