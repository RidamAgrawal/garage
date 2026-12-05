import Phaser from "phaser";

export type GameTextObject =
  | Phaser.GameObjects.Text
  | Phaser.GameObjects.BitmapText
  | Phaser.GameObjects.DynamicBitmapText;

export type DynamicTextCallback = Parameters<
  Phaser.GameObjects.DynamicBitmapText["setDisplayCallback"]
>[0];

export type GameTextEffect = "none" | "fire" | "rainbow" | "gold";

export interface GameTextShadow {
  offsetX?: number;
  offsetY?: number;
  color?: number;
  alpha?: number;
}

export interface GameTextStyle extends Omit<
  Phaser.Types.GameObjects.Text.TextStyle,
  "shadow"
> {
  textType?: "text" | "bitmap" | "dynamic-bitmap";

  fontKey?: string;

  bitmapShadow?: GameTextShadow;

  effect?: GameTextEffect;

  displayCallback?: DynamicTextCallback;

  duration?: number;
  rise?: number;
}
