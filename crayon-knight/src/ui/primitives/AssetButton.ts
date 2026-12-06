import Phaser from "phaser";
import {
  Button,
  type ButtonProps,
  type ButtonState,
} from "@/ui/primitives/Button";

export type ButtonAssetMode = "image" | "nine-slice" | "three-slice" | "tile";
export interface AssetButtonProps extends ButtonProps {
  textureKey?: string;
  noBackground?: boolean;
  mode?: ButtonAssetMode;
  stateTextures?: Partial<Record<ButtonState, string>>;
  sliceMargins?: number | [number, number, number, number];
}

const DEFAULT_STATE_TEXTURES: Record<
  string,
  Partial<Record<ButtonState, string>>
> = {
  Button_Blue_3Slides: {
    hover: "Button_Hover_3Slides",
    pressed: "Button_Blue_3Slides_Pressed",
  },
  SmallBlueRoundButton_Regular: {
    hover: "SmallBlueRoundButton_Hover",
    pressed: "SmallBlueRoundButton_Pressed",
  },
  Button_Blue: { hover: "Button_Hover", pressed: "Button_Blue" },
};

export class AssetButton extends Button {
  private skin?:
    | Phaser.GameObjects.Image
    | Phaser.GameObjects.NineSlice
    | Phaser.GameObjects.TileSprite;
  private assetProps: AssetButtonProps;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    props: AssetButtonProps,
  ) {
    super(scene, x, y, { ...props, backgroundAlpha: 0 });
    this.assetProps = props;
    this.skin = props.noBackground ? undefined : this.createSkin(scene, props);
    if (this.skin) {
      this.addAt(this.skin, 0);
    }
    this.refresh();
  }

  protected override onRender(changed: Partial<AssetButtonProps>): void {
    super.onRender(changed);
    this.assetProps = { ...this.assetProps, ...changed };
    if (
      changed.textureKey ||
      changed.mode ||
      changed.noBackground ||
      changed.width ||
      changed.height ||
      changed.sliceMargins
    ) {
      this.skin?.destroy();
      this.skin = this.assetProps.noBackground
        ? undefined
        : this.createSkin(this.scene, this.assetProps);
      if (this.skin) {
        this.addAt(this.skin, 0);
      }
    }
    this.applySkin(this.currentState());
  }

  protected override refresh(): void {
    super.refresh();
    if (this.skin && this.assetProps) {
      this.applySkin(this.currentState());
    }
  }

  private createSkin(
    scene: Phaser.Scene,
    p: AssetButtonProps,
  ):
    | Phaser.GameObjects.Image
    | Phaser.GameObjects.NineSlice
    | Phaser.GameObjects.TileSprite {
    if (!p.textureKey)
      throw new Error(
        "AssetButton requires textureKey unless noBackground is true",
      );
    const mode = p.mode ?? "image";
    if (mode === "nine-slice" || mode === "three-slice") {
      const s =
        p.sliceMargins ?? (mode === "three-slice" ? [32, 32, 0, 0] : 32);
      const [l, r, t, b] = Array.isArray(s) ? s : [s, s, s, s];
      return scene.add.nineslice(
        0,
        0,
        p.textureKey,
        0,
        p.width,
        p.height,
        l,
        r,
        t,
        b,
      );
    }
    if (mode === "tile")
      return scene.add.tileSprite(0, 0, p.width, p.height, p.textureKey);
    return scene.add
      .image(0, 0, p.textureKey)
      .setDisplaySize(p.width, p.height);
  }

  private applySkin(state: ButtonState): void {
    if (!this.skin) return;
    const baseTexture = this.assetProps.textureKey;
    const texture =
      this.assetProps.stateTextures?.[state] ??
      (baseTexture
        ? DEFAULT_STATE_TEXTURES[baseTexture]?.[state]
        : undefined) ??
      baseTexture;
    if (!texture) return;
    if (this.skin.texture?.key !== texture) this.skin.setTexture(texture);
    if (this.skin instanceof Phaser.GameObjects.Image)
      this.skin.setDisplaySize(this.assetProps.width, this.assetProps.height);
    if (this.skin instanceof Phaser.GameObjects.NineSlice)
      this.skin.setSize(this.assetProps.width, this.assetProps.height);
    if (this.skin instanceof Phaser.GameObjects.TileSprite)
      this.skin.setSize(this.assetProps.width, this.assetProps.height);
  }

  private currentState(): ButtonState {
    return this.assetProps.disabled
      ? "disabled"
      : this.pressed
        ? "pressed"
        : this.hovered
          ? "hover"
          : "normal";
  }
}
