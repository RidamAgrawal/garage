import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { UITheme } from "@/ui/core/UITheme";
import { GameText } from "@/ui/GameText";
import type { GameTextStyle } from "@/types/ui.types";
import { CURSORS } from "@/ui/Cursors";

export type ButtonState = "normal" | "hover" | "pressed" | "disabled";
export interface ButtonProps {
  label?: string;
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
  textStyles?: GameTextStyle;
  shadow?: {
    color?: number;
    alpha?: number;
    x?: number;
    y?: number;
    blur?: number;
  };
  prefix?: Phaser.GameObjects.GameObject;
  suffix?: Phaser.GameObjects.GameObject;
  badge?: Phaser.GameObjects.GameObject;
  iconKey?: string;
  iconPosition?: { x: number; y: number };
  iconSize?: number;
  badgeText?: string;
  disabled?: boolean;
  hitScale?: number;
  interactiveProps?: Phaser.Types.Input.InputConfiguration;
}
export interface ButtonEvents {
  click: () => void;
  hover: () => void;
  out: () => void;
  press: () => void;
  release: () => void;
}

export class Button extends UIComponent<ButtonProps, ButtonEvents> {
  protected background: Phaser.GameObjects.Graphics;
  protected label: GameText;
  protected pressed = false;
  protected hovered = false;
  private prefix?: Phaser.GameObjects.GameObject;
  private suffix?: Phaser.GameObjects.GameObject;
  private badge?: Phaser.GameObjects.GameObject;
  private icon?: Phaser.GameObjects.Image;
  private activePointerId?: number;
  private pointerOver = false;

  constructor(scene: Phaser.Scene, x: number, y: number, props: ButtonProps) {
    super(scene, x, y, props);
    this.background = scene.add.graphics();
    this.add(this.background);
    this.label = new GameText(scene, 0, 0, props.label ?? "", {
      textType: "dynamic-bitmap",
      ...props.textStyles,
    });
    this.add(this.label.textObj);
    if (props.iconKey) {
      this.icon = scene.add.image(0, 0, props.iconKey);
      this.add(this.icon);
    }
    this.setSize(props.width, props.height);
    scene.input.on("pointerdown", this.onPointerDown);
    scene.input.on("pointerup", this.onPointerUp);
    scene.input.on("pointermove", this.onPointerMove);
    this.project(props);
    this.refresh();
  }

  private onPointerDown = (pointer: Phaser.Input.Pointer): void => {
    if (this.props.disabled || !this.containsPointer(pointer)) return;
    this.activePointerId = pointer.id;
    this.pressed = true;
    this.refresh();
    this.emit("press");
  };

  private onPointerUp = (pointer: Phaser.Input.Pointer): void => {
    if (this.activePointerId !== pointer.id) return;
    this.activePointerId = undefined;
    const clicked = !this.props.disabled && this.containsPointer(pointer);
    this.pressed = false;
    this.refresh();
    this.emit("release");
    if (clicked) this.emit("click");
  };

  private onPointerMove = (pointer: Phaser.Input.Pointer): void => {
    const over = this.containsPointer(pointer);
    if (over === this.pointerOver) return;
    this.pointerOver = over;
    this.hovered = over;
    this.scene.input.setDefaultCursor(over ? CURSORS.hand : CURSORS.arrow);
    if (!this.props.disabled) {
      this.refresh();
      this.emit(over ? "hover" : "out");
    }
  };

  private containsPointer(pointer: Phaser.Input.Pointer): boolean {
    const bounds = this.getBounds();
    const scale = Math.max(0, this.props.hitScale ?? 1);
    const width = bounds.width * scale;
    const height = bounds.height * scale;
    const left = bounds.x + (bounds.width - width) / 2;
    const top = bounds.y + (bounds.height - height) / 2;
    return (
      pointer.x >= left &&
      pointer.x <= left + width &&
      pointer.y >= top &&
      pointer.y <= top + height
    );
  }

  protected onRender(changed: Partial<ButtonProps>): void {
    if (changed.label !== undefined) this.label.setText(this.props.label ?? "");
    if (changed.iconKey !== undefined) {
      this.icon?.destroy();
      this.icon = undefined;
      if (this.props.iconKey) {
        this.icon = this.scene.add.image(0, 0, this.props.iconKey);
        this.add(this.icon);
      }
    }
    if (
      ["prefix", "suffix", "badge", "badgeText"].some((key) => key in changed)
    )
      this.project(this.props);
    if (["width", "height"].some((key) => key in changed)) {
      this.setSize(this.props.width, this.props.height);
    }
    this.refresh();
  }

  protected refresh(): void {
    const p = this.props;
    const m = p.margin ?? 0;
    this.background.clear();
    const x = -p.width / 2 + m;
    const y = -p.height / 2 + m;
    const width = p.width - 2 * m;
    const height = p.height - 2 * m;
    if (p.shadow) {
      const s = p.shadow;
      this.background.fillStyle(s.color ?? 0x000000, s.alpha ?? 0.25);
      this.background.fillRoundedRect(
        x + (s.x ?? 2),
        y + (s.y ?? 3),
        width,
        height,
        (p.borderRadius ?? 0) + (s.blur ?? 0),
      );
    }
    this.background.fillStyle(
      p.backgroundColor ?? UITheme.colors.wood,
      p.backgroundAlpha ?? 1,
    );
    this.background.fillRoundedRect(x, y, width, height, p.borderRadius ?? 0);
    if (p.borderWidth) {
      this.background.lineStyle(
        p.borderWidth,
        p.borderColor ?? UITheme.colors.ink,
      );
      this.background.strokeRoundedRect(
        x,
        y,
        width,
        height,
        p.borderRadius ?? 0,
      );
    }
    this.setAlpha(p.disabled ? 0.55 : 1);
    if (this.input) this.input.enabled = !p.disabled;
    const pad = typeof p.padding === "number" ? p.padding : (p.padding?.x ?? 0);
    this.label.textObj.setPosition(pad ? -p.width / 2 + pad : 0, -5);
    if (this.icon)
      this.icon
        .setPosition(p.iconPosition?.x ?? 0, p.iconPosition?.y ?? 0)
        .setDisplaySize(p.iconSize ?? 24, p.iconSize ?? 24);
    this.layoutSlots();
  }

  protected renderState(_state: ButtonState): void {
    this.refresh();
  }

  public override destroy(fromScene?: boolean): void {
    this.scene?.input.off("pointerdown", this.onPointerDown);
    this.scene?.input.off("pointerup", this.onPointerUp);
    this.scene?.input.off("pointermove", this.onPointerMove);
    if (this.pointerOver) this.scene?.input.setDefaultCursor(CURSORS.arrow);
    super.destroy(fromScene);
  }

  private project(props: ButtonProps): void {
    this.replaceSlot("prefix", props.prefix);
    this.replaceSlot("suffix", props.suffix);
    this.replaceSlot(
      "badge",
      props.badge ??
        (props.badgeText
          ? new GameText(this.scene, 0, 0, props.badgeText, {
              textType: "bitmap",
              fontKey: "medievalSharp",
              fontSize: props.fontSize ?? 10,
              color: "#ffd34d",
            }).textObj.setOrigin(0.5)
          : undefined),
    );
    this.layoutSlots();
  }

  private replaceSlot(
    key: "prefix" | "suffix" | "badge",
    value?: Phaser.GameObjects.GameObject,
  ): void {
    const current = this[key];
    if (current === value) return;
    if (current) this.remove(current, true);
    this[key] = value;
    if (value) this.add(value);
  }

  private layoutSlots(): void {
    const p = this.props;
    const pad = typeof p.padding === "number" ? p.padding : (p.padding?.x ?? 8);
    const setPosition = (
      object: Phaser.GameObjects.GameObject | undefined,
      x: number,
      y: number,
    ) => {
      (
        object as
          | (Phaser.GameObjects.GameObject & {
              setPosition(x: number, y: number): unknown;
            })
          | undefined
      )?.setPosition(x, y);
    };
    setPosition(this.prefix, -p.width / 2 + pad + 12, 0);
    setPosition(this.suffix, p.width / 2 - pad - 12, 0);
    setPosition(this.badge, p.width / 2, -p.height / 2);
  }
}
