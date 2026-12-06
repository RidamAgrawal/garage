import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { UITheme } from "@/ui/core/UITheme";
import { GameText } from "@/ui/GameText";

export interface PanelProps {
  width: number;
  height: number;
  backgroundColor?: number;
  backgroundAlpha?: number;
  borderColor?: number;
  borderWidth?: number;
  borderRadius?: number;
  padding?: number | { x: number; y: number };
  margin?: number;
  fontSize?: number;
  fontWeight?: string;
  shadow?: {
    color?: number;
    alpha?: number;
    x?: number;
    y?: number;
    blur?: number;
  };
  headerTitle?: string;
  headerIcon?: Phaser.GameObjects.GameObject;
  subheader?: Phaser.GameObjects.GameObject;
  subheaderY?: number;
  content?: Phaser.GameObjects.GameObject;
  footer?: Phaser.GameObjects.GameObject;
}

export class Panel extends UIComponent<PanelProps, Record<string, never>> {
  protected background: Phaser.GameObjects.Graphics;
  private title?: GameText;
  private slots: Phaser.GameObjects.GameObject[] = [];

  constructor(scene: Phaser.Scene, x: number, y: number, props: PanelProps) {
    super(scene, x, y, props);
    this.background = scene.add.graphics();
    this.add(this.background);
    this.addProjected(props);
    this.drawBackground();
    this.layout();
  }

  protected onRender(changed: Partial<PanelProps>): void {
    if (
      [
        "width",
        "height",
        "backgroundColor",
        "backgroundAlpha",
        "borderColor",
        "borderWidth",
        "borderRadius",
        "shadow",
      ].some((key) => key in changed)
    )
      this.drawBackground();
    if (
      [
        "width",
        "height",
        "padding",
        "margin",
        "fontSize",
        "fontWeight",
        "headerTitle",
      ].some((key) => key in changed)
    )
      this.layout();
    if ("headerTitle" in changed) this.updateTitle();
  }

  private drawBackground(): void {
    const p = this.props;
    const margin = p.margin ?? 0;
    const radius = Math.max(0, p.borderRadius ?? 0);
    const x = -p.width / 2 + margin;
    const y = -p.height / 2 + margin;
    const width = p.width - 2 * margin;
    const height = p.height - 2 * margin;
    this.background.clear();
    if (p.shadow) {
      const s = p.shadow;
      this.background.fillStyle(s.color ?? 0x000000, s.alpha ?? 0.25);
      this.background.fillRoundedRect(
        x + (s.x ?? 4),
        y + (s.y ?? 5),
        width,
        height,
        radius + (s.blur ?? 0),
      );
    }
    this.background.fillStyle(
      p.backgroundColor ?? UITheme.colors.parchment,
      p.backgroundAlpha ?? 1,
    );
    this.background.fillRoundedRect(
      x,
      y,
      width,
      height,
      radius,
    );
    if (p.borderWidth) {
      this.background.lineStyle(
        p.borderWidth,
        p.borderColor ?? UITheme.colors.wood,
        1,
      );
      this.background.strokeRoundedRect(
        x,
        y,
        width,
        height,
        radius,
      );
    }
  }

  private addProjected(props: PanelProps): void {
    this.title = props.headerTitle
      ? new GameText(this.scene, 0, 0, props.headerTitle, {
          textType: "bitmap",
          fontKey: "medievalSharp",
          fontSize: props.fontSize ?? 18,
        })
      : undefined;
    this.title?.textObj.setOrigin(0, 0);
    const slots = [
      props.headerIcon,
      this.title?.textObj,
      props.subheader,
      props.content,
      props.footer,
    ];
    this.slots = slots.filter(
      (slot): slot is Phaser.GameObjects.GameObject => !!slot,
    );
    this.add(this.slots);
  }

  private updateTitle(): void {
    const value = this.props.headerTitle;
    if (!value && this.title) {
      this.remove(this.title.textObj, true);
      this.title = undefined;
    } else if (value && this.title) this.title.setText(value);
    else if (value) {
      this.title = new GameText(this.scene, 0, 0, value, {
        textType: "bitmap",
        fontKey: "medievalSharp",
        fontSize: this.props.fontSize ?? 18,
      });
      this.slots.unshift(this.title.textObj);
      this.addAt(this.title.textObj, Math.min(1, this.list.length));
    }
  }

  private layout(): void {
    const pad = this.props.padding ?? UITheme.spacing.md;
    const px = typeof pad === "number" ? pad : pad.x;
    const py = typeof pad === "number" ? pad : pad.y;
    const x = -this.props.width / 2 + px;
    let y = -this.props.height / 2 + py;
    if (this.title) {
      this.title.setPosition(x, y);
      y += this.title.textObj.height + py / 2;
    }
    for (const slot of this.slots) {
      if (slot === this.title?.textObj) continue;
      const positioned = slot as Phaser.GameObjects.GameObject & {
        setPosition(x: number, y: number): unknown;
        displayHeight?: number;
      };
      if (slot === this.props.subheader) {
        positioned.setPosition(0, this.props.subheaderY ?? y);
      } else {
        positioned.setPosition(x, y);
      }
      y += positioned.displayHeight ?? py;
    }
  }
}
