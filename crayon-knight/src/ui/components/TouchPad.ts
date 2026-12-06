import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { Button } from "@/ui/primitives/Button";
import { AssetButton } from "@/ui/primitives/AssetButton";
import type { TouchAction } from "@/types/input.types";
import { CURSORS } from "../Cursors";

export type { TouchAction } from "@/types/input.types";
export interface TouchPadProps {
  canDefend: boolean;
}
export interface TouchPadEvents {
  inputDown: (action: TouchAction) => void;
  inputUp: (action: TouchAction) => void;
}

export const actionButtonConfig = [
  { action: "attack", dx: -1, dy: 0, key: "swordIcon" },
  { action: "defend", dx: 1, dy: 0, key: "shieldIcon" },
  { action: "jump", dx: 0, dy: 1, key: "jumpIcon" },
];

export class TouchPad extends UIComponent<TouchPadProps, TouchPadEvents> {
  private root: Phaser.GameObjects.Container;
  private thumb!: Phaser.GameObjects.Image;
  private activePointer = -1;
  private origin = { x: 0, y: 0, radius: 1 };
  private defendButton?: Button;
  static isTouchDevice = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(hover: none) and (pointer: coarse)").matches;

  constructor(
    scene: Phaser.Scene,
    props: TouchPadProps = { canDefend: false },
  ) {
    super(scene, 0, 0, props);
    this.root = scene.add.container(0, 0);
    this.add(this.root);
    this.layout();
    scene.scale.on("resize", this.layout, this);
    scene.input.on("pointermove", this.moveStick, this);
    scene.input.on("pointerup", this.endStick, this);
  }

  protected onRender(_changed: Partial<TouchPadProps>): void {
    this.defendButton?.setProps({ disabled: !this.props.canDefend });
  }

  private layout = (): void => {
    this.releaseAll();
    this.root.removeAll(true);
    const { width, height } = this.scene.scale;
    const unit = this.scene.scale.displayScale.x || 1;
    const radius = Phaser.Math.Clamp(
      Math.min(width, height) * 0.055,
      24 * unit,
      32 * unit,
    );
    const margin = Math.max(
      16 * unit,
      Math.min(24 * unit, Math.min(width, height) * 0.04),
    );
    const stickRadius = Math.max(
      48 * unit,
      Math.min(56 * unit, Math.min(width, height) * 0.1),
    );
    const x = margin + stickRadius,
      y = height - margin - stickRadius;
    this.origin = { x, y, radius: stickRadius };
    const base = this.scene.add
      .circle(x, y, stickRadius, 0x1a1a2e, 0.35)
      .setStrokeStyle(3 * unit, 0xefe1ab, 0.6)
      .setInteractive(
        new Phaser.Geom.Circle(stickRadius, stickRadius, stickRadius),
        Phaser.Geom.Circle.Contains,
      );
    base.on("pointerdown", (p: Phaser.Input.Pointer) => {
      this.activePointer = p.id;
      this.moveStick(p);
    });
    this.thumb = this.scene.add
      .image(x, y, "TinyRoundBlueButton")
      .setDisplaySize(stickRadius, stickRadius);
    this.root.add([base, this.thumb]);

    const spacing = 1.45 * radius;
    const centerX = width - margin - spacing - radius,
      centerY = height - margin - spacing - radius;
    for (const { action, dx, dy, key } of actionButtonConfig) {
      const bx = centerX + dx * spacing,
        by = centerY + dy * spacing;
      const button = new AssetButton(this.scene, bx, by, {
        label: "",
        iconKey: key,
        iconPosition: { x: 0, y: 0 },
        iconSize: radius,
        width: 2 * radius,
        height: 2 * radius,
        textureKey: "SmallBlueRoundButton_Regular",
        mode: "image",
        stateTextures: {
          normal: "SmallBlueRoundButton_Regular",
          pressed: "SmallBlueRoundButton_Pressed",
          disabled: "SmallBlueRoundButton_Disabled_Regular",
        },
        disabled: action === "defend" && !this.props.canDefend,
        backgroundColor:
          action === "defend" && !this.props.canDefend ? 0x77726b : 0x245d84,
        borderRadius: radius,
        interactiveProps: {
          cursor: CURSORS.hand,
        },
      });
      if (action === "defend") this.defendButton = button;
      button.on("press", () => this.emit("inputDown", action));
      button.on("release", () => this.emit("inputUp", action));
      this.root.add(button);
    }
  };

  private moveStick = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.id !== this.activePointer) return;
    const { x, y, radius } = this.origin;
    const dx = pointer.x - x,
      dy = pointer.y - y;
    const scale = Math.min(1, radius / (Math.hypot(dx, dy) || 1));
    this.thumb.setPosition(x + dx * scale, y + dy * scale);
    for (const [action, down] of [
      ["left", dx < -radius * 0.3],
      ["right", dx > radius * 0.3],
      ["up", dy < -radius * 0.3],
      ["down", dy > radius * 0.3],
    ] as const) {
      if (down) this.emit("inputDown", action);
      else this.emit("inputUp", action);
    }
  };

  private endStick = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.id !== this.activePointer) return;
    this.activePointer = -1;
    this.thumb.setPosition(this.origin.x, this.origin.y);
    this.releaseAll();
  };

  private releaseAll(): void {
    for (const action of [
      "left",
      "right",
      "up",
      "down",
      "attack",
      "defend",
      "jump",
    ] as const)
      this.emit("inputUp", action);
  }

  public override destroy(fromScene?: boolean): void {
    this.releaseAll();
    this.scene?.scale.off("resize", this.layout, this);
    this.scene?.input.off("pointermove", this.moveStick, this);
    this.scene?.input.off("pointerup", this.endStick, this);
    super.destroy(fromScene);
  }
}
