import {
  DynamicTextCallback,
  GameTextEffect,
  GameTextObject,
  GameTextStyle,
} from "@/types/ui.types";
import Phaser from "phaser";

/**
 * Static utility for rendering Game text in the game world.
 * Typical use case: Damage numbers or gold pickups.
 * Visual feedback ke liye yeh class ek clean aur reusable abstraction provide karti hai.
 */
export class GameText {
  private _textObj: GameTextObject;

  public set textObj(textObj: GameTextObject) {
    this._textObj = textObj;
  }
  public get textObj(): GameTextObject {
    return this._textObj;
  }
  private readonly shadowObj?: Phaser.GameObjects.BitmapText;
  /**
   * Creates a Game text that moves up and fades out.
   * @param scene The active Phaser scene.
   * @param x The starting world X coordinate.
   * @param y The starting world Y coordinate.
   * @param text The text to display.
   * @param color The hex color code or string for the text (default: '#ffffff').
   */
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    text: string,
    styles: GameTextStyle = {},
  ) {
    const {
      textType = "text",
      fontKey = "medievalSharp",
      bitmapShadow,
      displayCallback,
      effect = "none",
      duration = 800,
      rise = 30,
      ...textStyles
    } = styles;

    const fontSize = Number(textStyles.fontSize ?? 32);

    if (styles?.textType === "dynamic-bitmap") {
      const dynamicText = scene.add
        .dynamicBitmapText(x, y, fontKey, text, fontSize)
        .setOrigin(0.5);
      this._textObj = dynamicText;
      // Custom callback takes priority over built-in effects.
      const callback = displayCallback ?? this.getEffectCallback(effect);

      if (callback) {
        dynamicText.setDisplayCallback(callback);
      }
    } else if (styles?.textType === "bitmap") {
      // creates shadow only when requested
      if (bitmapShadow) {
        this.shadowObj = scene.add
          .bitmapText(
            x + (bitmapShadow.offsetX ?? 2),
            y + (bitmapShadow.offsetY ?? 2),
            fontKey,
            text,
            fontSize,
          )
          .setOrigin(0.5)
          .setTint(bitmapShadow.color ?? 0x000000)
          .setAlpha(bitmapShadow.alpha ?? 0.7);
      }
      const bitmapText = scene.add
        .bitmapText(x, y, fontKey, text, fontSize)
        .setOrigin(0.5);
      this._textObj = bitmapText;
      if (textStyles.color) {
        bitmapText.setTint(
          Phaser.Display.Color.HexStringToColor(String(textStyles.color)).color,
        );
      }
    } else {
      const regularText = scene.add
        .text(x, y, text, {
          fontSize: "16px",
          fontFamily: "Arial",
          fontStyle: "bold",
          color: "#ffffff",
          stroke: "#000000",
          strokeThickness: 3,
          ...textStyles,
        })
        .setOrigin(0.5, 0.5);
      this._textObj = regularText;

      // Tween: move up 30px, fade alpha to 0, duration 800ms, ease 'Power2'
      scene.tweens.add({
        targets: [this._textObj, this.shadowObj].filter(Boolean),
        y: `-=${rise}`,
        alpha: 0,
        duration,
        ease: "Power2",
        onComplete: () => {
          this._textObj.destroy();
          this.shadowObj?.destroy();
        },
      });
    }
  }

  private getEffectCallback(
    effect: GameTextEffect,
  ): DynamicTextCallback | undefined {
    switch (effect) {
      case "fire":
        return (data) => {
          const progress = Phaser.Math.FloatBetween(0.3, 1);

          const color = Phaser.Display.Color.Interpolate.ColorWithColor(
            Phaser.Display.Color.HexStringToColor("#FFCC55"),
            Phaser.Display.Color.HexStringToColor("#FF3300"),
            100,
            Math.floor(progress * 100),
          );

          const tint = Phaser.Display.Color.GetColor(color.r, color.g, color.b);

          data.tint = {
            topLeft: tint,
            topRight: tint,
            bottomLeft: tint,
            bottomRight: tint,
          };

          return data;
        };

      case "gold":
        return (data) => {
          const tint = 0xffcc55;

          data.tint = {
            topLeft: tint,
            topRight: tint,
            bottomLeft: tint,
            bottomRight: tint,
          };

          return data;
        };

      case "rainbow":
        return (data) => {
          const hue = (data.index * 25) % 360;

          const color = Phaser.Display.Color.HSVToRGB(hue / 360, 1, 1);
          const tint = Phaser.Display.Color.GetColor(
            color instanceof Phaser.Display.Color ? color.red : color.r,
            color instanceof Phaser.Display.Color ? color.green : color.g,
            color instanceof Phaser.Display.Color ? color.blue : color.b,
          );

          data.tint = {
            topLeft: tint,
            topRight: tint,
            bottomLeft: tint,
            bottomRight: tint,
          };

          return data;
        };

      default:
        return undefined;
    }
  }

  public destroy(): void {
    this._textObj.destroy();
    this.shadowObj?.destroy();
  }

  public setPosition(x: number, y: number): this {
    this._textObj.setPosition(x, y);
    this.shadowObj?.setPosition(x, y);
    return this;
  }

  public setAlpha(alpha: number): this {
    this._textObj.setAlpha(alpha);
    this.shadowObj?.setAlpha(alpha);
    return this;
  }

  public setText(text: string): this {
    this._textObj.setText(text);
    this.shadowObj?.setText(text);
    return this;
  }
}
