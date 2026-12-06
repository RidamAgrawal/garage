import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { GameText } from "@/ui/GameText";

export interface GoldDisplayProps {
  amount: number;
}
export class GoldDisplay extends UIComponent<
  GoldDisplayProps,
  Record<string, never>
> {
  private text: GameText;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    props: GoldDisplayProps = { amount: 0 },
  ) {
    super(scene, x, y, props);
    this.text = new GameText(scene, 0, 0, `G ${this.props.amount}`, {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 18,
      color: "#ffd700",
    });
    this.text.textObj.setOrigin(0, 0.5);
    this.add(this.text.textObj);
    this.onRender({});
  }

  protected onRender(changed: Partial<GoldDisplayProps>): void {
    if (changed.amount !== undefined) {
      this.text.setText(`G ${this.props.amount}`);
      if (changed.amount !== undefined && this.props.amount > 0)
        this.scene.tweens.add({
          targets: this,
          scale: 1.12,
          duration: 90,
          yoyo: true,
        });
    }
  }
}
