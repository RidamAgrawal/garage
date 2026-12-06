import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";

export interface ProgressBarProps {
  value: number;
  max: number;
  width: number;
  height: number;
  segments?: number;
  fillColor?: number;
  animated?: boolean;
}

export class ProgressBar extends UIComponent<
  ProgressBarProps,
  Record<string, never>
> {
  protected track: Phaser.GameObjects.Rectangle;
  protected fill: Phaser.GameObjects.Rectangle;
  private segmentLines: Phaser.GameObjects.Rectangle[] = [];

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    props: ProgressBarProps,
  ) {
    super(scene, x, y, props);
    this.track = scene.add
      .rectangle(0, 0, props.width, props.height, 0x33271c)
      .setOrigin(0, 0.5);
    this.fill = scene.add
      .rectangle(2, 0, 0, props.height - 4, props.fillColor ?? 0xd94b4b)
      .setOrigin(0, 0.5);
    this.add([this.track, this.fill]);
    this.setSize(props.width, props.height);
    this.makeSegments(props.segments ?? 0);
    this.onRender({});
  }

  protected onRender(changed: Partial<ProgressBarProps>): void {
    if (changed.width !== undefined || changed.height !== undefined) {
      this.track.setSize(this.props.width, this.props.height);
      this.fill.setSize(this.fill.width, this.props.height - 4);
      this.setSize(this.props.width, this.props.height);
      this.makeSegments(this.props.segments ?? 0);
    }
    if (changed.segments !== undefined)
      this.makeSegments(this.props.segments ?? 0);
    if (changed.fillColor !== undefined)
      this.fill.setFillStyle(this.props.fillColor ?? 0xd94b4b);
    this.updateValue();
  }

  private updateValue(): void {
    const fraction = Phaser.Math.Clamp(
      this.props.max > 0 ? this.props.value / this.props.max : 0,
      0,
      1,
    );
    const width = (this.props.width - 4) * fraction;
    this.scene.tweens.killTweensOf(this.fill);
    if (this.props.animated)
      this.scene.tweens.add({
        targets: this.fill,
        width,
        duration: 140,
        ease: "Quad.easeOut",
      });
    else this.fill.setSize(width, this.props.height - 4);
  }

  private makeSegments(count: number): void {
    this.segmentLines.forEach((line) => line.destroy());
    this.segmentLines = [];
    for (let i = 1; i < count; i++) {
      const x = 2 + ((this.props.width - 4) * i) / count;
      const line = this.scene.add.rectangle(
        x,
        0,
        2,
        this.props.height,
        0x33271c,
      );
      this.segmentLines.push(line);
      this.add(line);
    }
  }
}
