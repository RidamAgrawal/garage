import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { UITheme } from "@/ui/core/UITheme";
import { Panel } from "@/ui/primitives/Panel";
import { GameText } from "@/ui/GameText";

export interface TooltipProps {
  visible: boolean;
  title: string;
  lines: string[];
  x: number;
  y: number;
  width?: number;
}
export class Tooltip extends UIComponent<TooltipProps, Record<string, never>> {
  private panel: Panel;
  private heading: GameText;
  private content: GameText;
  private panelHeight = 96;

  constructor(scene: Phaser.Scene, props: TooltipProps) {
    super(scene, props.x, props.y, props);
    const width = props.width ?? 240;
    this.panel = new Panel(scene, 0, 0, {
      width,
      height: this.panelHeight,
      backgroundColor: UITheme.colors.wood,
      borderColor: UITheme.colors.parchment,
      borderWidth: 2,
      borderRadius: 6,
      padding: 14,
    });
    this.heading = new GameText(scene, 0, -30, props.title, {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 16,
      color: "#ffffff",
    });
    this.heading.textObj.setOrigin(0.5);
    this.content = new GameText(
      scene,
      -width / 2 + 14,
      -8,
      props.lines.join("\n"),
      {
        textType: "bitmap",
        fontKey: "medievalSharp",
        fontSize: 16,
        color: "#ffffff",
      },
    );
    this.add([this.panel, this.heading.textObj, this.content.textObj]);
    this.onRender({});
  }

  protected onRender(changed: Partial<TooltipProps>): void {
    if (changed.title !== undefined) this.heading.setText(this.props.title);
    if (changed.lines !== undefined)
      this.content.setText(this.props.lines.join("\n"));
    this.panelHeight = Math.max(72, 56 + this.content.textObj.height);
    this.panel.setProps({ height: this.panelHeight });
    const width = this.props.width ?? 240;
    const top = -this.panelHeight / 2;
    this.heading.textObj.setY(top + 22);
    this.content.setPosition(-width / 2 + 14, top + 40);
    const bounds = this.scene.scale;
    this.setPosition(
      Phaser.Math.Clamp(this.props.x, width / 2, bounds.width - width / 2),
      Phaser.Math.Clamp(
        this.props.y,
        this.panelHeight / 2,
        bounds.height - this.panelHeight / 2,
      ),
    );
    this.setVisible(this.props.visible);
  }
}
