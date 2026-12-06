import Phaser from "phaser";
import { ProgressBar, type ProgressBarProps } from "@/ui/primitives/ProgressBar";

export type ProgressBarVariant = "default" | "BigBar" | "SmallBar";
export interface AssetProgressBarProps extends ProgressBarProps {
  variant?: ProgressBarVariant;
}

const BAR_TEXTURES: Partial<Record<ProgressBarVariant, { base: string; fill: string }>> = {
  BigBar: { base: "BigBar_Base", fill: "BigBar_Fill" },
  SmallBar: { base: "SmallBar_Base", fill: "SmallBar_Fill" },
};

type BaseParts = {
  left: Phaser.GameObjects.Image;
  center: Phaser.GameObjects.TileSprite;
  right: Phaser.GameObjects.Image;
};

export class AssetProgressBar extends ProgressBar {
  private base?: BaseParts;
  private assetFill?: Phaser.GameObjects.TileSprite;

  constructor(scene: Phaser.Scene, x: number, y: number, props: AssetProgressBarProps) {
    super(scene, x, y, props);
    this.setVariant(props.variant ?? "default");
    this.refreshAssets();
  }

  protected override onRender(changed: Partial<AssetProgressBarProps>): void {
    super.onRender(changed);
    if (!this.base || !this.assetFill) return;
    this.refreshAssets();
  }

  private setVariant(variant: ProgressBarVariant): void {
    const textures = BAR_TEXTURES[variant];
    if (!textures) return;

    const baseTexture = this.scene.textures.get(textures.base);
    const frames = {
      left: `asset-progress-${variant}-left`,
      center: `asset-progress-${variant}-center`,
      right: `asset-progress-${variant}-right`,
    };
    if (!baseTexture.has(frames.left)) baseTexture.add(frames.left, 0, 0, 0, 64, 64);
    if (!baseTexture.has(frames.center)) baseTexture.add(frames.center, 0, 128, 0, 64, 64);
    if (!baseTexture.has(frames.right)) baseTexture.add(frames.right, 0, 256, 0, 64, 64);

    this.track.setVisible(false);
    this.fill.setVisible(false);
    this.base = {
      left: this.scene.add.image(0, 0, textures.base, frames.left).setOrigin(0, 0.5),
      center: this.scene.add.tileSprite(0, 0, 0, this.props.height, textures.base, frames.center)
        .setOrigin(0, 0.5),
      right: this.scene.add.image(0, 0, textures.base, frames.right).setOrigin(0, 0.5),
    };
    this.assetFill = this.scene.add.tileSprite(0, 0, 0, this.props.height, textures.fill)
      .setOrigin(0, 0.5);
    this.add([this.base.left, this.base.center, this.base.right, this.assetFill]);
  }

  private refreshAssets(): void {
    if (!this.base || !this.assetFill) return;

    const xScale = this.props.width / 320;
    const yScale = this.props.height / 64;
    const capWidth = 64 * xScale;
    const fillWidth = Math.max(0, this.props.width - capWidth * 2);
    const fraction = Phaser.Math.Clamp(
      this.props.max > 0 ? this.props.value / this.props.max : 0,
      0,
      1,
    );
    const targetWidth = fillWidth * fraction;

    this.base.left.setPosition(0, 0).setDisplaySize(capWidth, this.props.height);
    this.base.center.setPosition(capWidth, 0)
      .setTileScale(xScale, yScale)
      .setSize(fillWidth, this.props.height);
    this.base.right.setPosition(this.props.width - capWidth, 0)
      .setDisplaySize(capWidth, this.props.height);
    this.assetFill.setPosition(capWidth, 0).setTileScale(xScale, yScale);

    this.scene.tweens.killTweensOf(this.assetFill);
    if (this.props.animated) {
      this.scene.tweens.add({
        targets: this.assetFill,
        width: targetWidth,
        duration: 140,
        ease: "Quad.easeOut",
      });
    } else this.assetFill.setSize(targetWidth, this.props.height);
  }
}
