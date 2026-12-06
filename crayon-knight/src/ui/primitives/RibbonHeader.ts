import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { GameText } from "@/ui/GameText";

export interface RibbonHeaderProps {
  text: string;
  width: number;
  tint?: number;
}
export class RibbonHeader extends UIComponent<
  RibbonHeaderProps,
  Record<string, never>
> {
  private ribbon: Phaser.GameObjects.NineSlice;
  private title: GameText;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    props: RibbonHeaderProps,
  ) {
    super(scene, x, y, props);
    this.ribbon = scene.add.nineslice(
      0,
      0,
      "Ribbon_Blue_3Slides",
      0,
      props.width,
      64,
      64,
      64,
      0,
      0,
      true,
      false,
    );
    this.title = new GameText(scene, 0, 0, props.text, {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 32,
    });
    this.title.textObj.setOrigin(0.5);
    this.add([this.ribbon, this.title.textObj]);
    this.onRender({});
  }

  protected onRender(changed: Partial<RibbonHeaderProps>): void {
    if (changed.text !== undefined) this.title.setText(this.props.text);
    if (changed.width !== undefined) this.ribbon.setSize(this.props.width, 64);
    this.title.setPosition(0, 0);
    this.ribbon.setTint(this.props.tint ?? 0xffffff);
  }
}
