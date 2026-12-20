import Phaser from "phaser";
import { TextInput, type TextInputProps } from "@/ui/primitives/TextInput";

// Source artwork bounds exclude transparent borders. Caps stay proportional as fields resize.
const SKINS = {
  Button_Blue_3Slides: {
    crop: [7, 0, 178, 56],
    margins: [28, 28, 0, 0],
    designHeight: 56,
  },
  WoodTable_sum: {
    crop: [117, 107, 232, 252],
    margins: [41, 41, 40, 55],
    designHeight: 156,
  },
  SpecialPaper_sum: {
    crop: [73, 84, 174, 151],
    margins: [29, 29, 24, 24],
    designHeight: 106,
  },
} as const;

export interface AssetsTextInputProps extends TextInputProps {
  textureKey: keyof typeof SKINS;
}

export class AssetsTextInput extends TextInput<AssetsTextInputProps> {
  private skin?: Phaser.GameObjects.NineSlice | Phaser.GameObjects.Container;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    props: AssetsTextInputProps,
  ) {
    super(scene, x, y, props);
    this.createSkin();
  }

  protected override get appearance(): "light" | "dark" {
    return this.props.textureKey === "Button_Blue_3Slides" ? "light" : "dark";
  }

  protected override get contentY(): number {
    // Center the field above the painted bottom shadow.
    return this.props.textureKey === "SpecialPaper_sum"
      ? 0
      : -Math.round(this.props.height / 16);
  }

  protected override onRender(changed: Partial<AssetsTextInputProps>): void {
    super.onRender(changed);
    if ("textureKey" in changed || "width" in changed || "height" in changed) {
      this.skin?.destroy();
      this.createSkin();
    }
  }

  private createSkin(): void {
    const { textureKey, width, height } = this.props;
    const { crop, margins, designHeight } = SKINS[textureKey];
    const texture = this.scene.textures.get(textureKey);
    const frame = "text-input";
    const [x, y, w, h] = crop;
    const [left, right, top, bottom] = margins;
    const scale = Math.min(height / designHeight, width / (left + right + 1));
    if (this.scene.game.renderer.type === Phaser.CANVAS) {
      // Phaser's NineSlice is WebGL only. Reuse the same source cuts on Canvas.
      const group = this.scene.add.container(0, 0);
      const sx = [x, x + left, x + w - right, x + w];
      const sy = [y, y + top, y + h - bottom, y + h];
      const dx = [
        0,
        Math.round(left * scale),
        width - Math.round(right * scale),
        width,
      ];
      const dy = [
        0,
        Math.round(top * scale),
        height - Math.round(bottom * scale),
        height,
      ];
      for (let row = 0; row < 3; row++) {
        if (sy[row] === sy[row + 1]) continue;
        for (let col = 0; col < 3; col++) {
          const key = `${frame}-${row}-${col}`;
          if (!texture.has(key))
            texture.add(
              key,
              0,
              sx[col],
              sy[row],
              sx[col + 1] - sx[col],
              sy[row + 1] - sy[row],
            );
          group.add(
            this.scene.add
              .image(dx[col] - width / 2, dy[row] - height / 2, textureKey, key)
              .setOrigin(0)
              .setDisplaySize(dx[col + 1] - dx[col], dy[row + 1] - dy[row]),
          );
        }
      }
      this.skin = group;
    } else {
      if (!texture.has(frame)) texture.add(frame, 0, x, y, w, h);
      this.skin = this.scene.add
        .nineslice(
          0,
          0,
          textureKey,
          frame,
          width / scale,
          height / scale,
          left,
          right,
          top,
          bottom,
          true,
          false,
        )
        .setDisplaySize(width, height);
    }
    this.addAt(this.skin, 0);
  }
}
