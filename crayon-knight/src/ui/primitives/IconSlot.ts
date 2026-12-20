import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { UITheme } from "@/ui/core/UITheme";
import { GameText } from "@/ui/GameText";

export interface IconSlotProps {
  size: number;
  iconKey?: string;
  iconSize?: number;
  locked?: "unknown" | "padlock";
  checked?: boolean;
  selected?: boolean;
  rarity?: keyof typeof UITheme.rarity;
  label?: string;
}
export interface IconSlotEvents {
  click: () => void;
  hover: () => void;
  out: () => void;
}

export class IconSlot extends UIComponent<IconSlotProps, IconSlotEvents> {
  private frame: Phaser.GameObjects.Rectangle;
  private icon?: Phaser.GameObjects.Image;
  private mark: GameText;
  private caption: GameText;

  constructor(scene: Phaser.Scene, x: number, y: number, props: IconSlotProps) {
    super(scene, x, y, props);
    this.frame = scene.add
      .rectangle(0, 0, props.size, props.size, 0x33271c)
      .setStrokeStyle(3, UITheme.rarity[props.rarity ?? "common"]);
    this.mark = new GameText(scene, 0, 0, "?", {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 24,
      color: "#ffffff",
    });
    this.mark.textObj.setOrigin(0.5);
    this.caption = new GameText(
      scene,
      0,
      props.size / 2 + 10,
      props.label ?? "",
      {
        textType: "bitmap",
        fontKey: "medievalSharp",
        fontSize: 14,
        color: "#ffffff",
      },
    );
    this.caption.textObj.setOrigin(0.5);
    this.add([this.frame, this.mark.textObj, this.caption.textObj]);
    this.setSize(props.size, props.size);
    this.frame.setInteractive();
    this.frame.on("pointerdown", () => this.emit("click"));
    this.frame.on("pointerover", () => this.emit("hover"));
    this.frame.on("pointerout", () => this.emit("out"));
    this.onRender({});
  }

  protected onRender(_changed: Partial<IconSlotProps>): void {
    if (this.props.iconKey && !this.icon) {
      this.icon = this.scene.add.image(0, 0, this.props.iconKey);
      this.addAt(this.icon, 1);
    }
    if (this.icon) {
      this.icon.setVisible(!!this.props.iconKey && !this.props.locked);
      if (this.props.iconKey) {
        const size = this.props.iconSize ?? this.props.size * 0.68;
        this.icon.setTexture(this.props.iconKey).setDisplaySize(size, size);
      }
    }
    this.mark.setText(
      this.props.checked
        ? "✓"
        : this.props.locked === "padlock"
          ? "🔒"
          : this.props.locked === "unknown" || !this.props.iconKey
            ? "?"
            : "",
    );
    this.mark.textObj.setVisible(!!this.mark.textObj.text);
    this.caption
      .setText(this.props.label ?? "")
      .setPosition(0, this.props.size / 2 + 10);
    this.frame
      .setSize(this.props.size, this.props.size)
      .setStrokeStyle(
        this.props.selected ? 5 : 3,
        this.props.rarity
          ? UITheme.rarity[this.props.rarity]
          : UITheme.colors.parchment,
      );
  }
}
