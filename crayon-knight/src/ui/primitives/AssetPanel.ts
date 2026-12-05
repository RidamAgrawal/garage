import Phaser from "phaser";
import { Panel, type PanelProps } from "@/ui/primitives/Panel";

export interface AssetPanelProps extends PanelProps {
  textureKey: string;
  sliceMargins?: number | [number, number, number, number];
  frameMode?: "nine-slice" | "tile-nine";
}

export class AssetPanel extends Panel {
  private frame: Phaser.GameObjects.NineSlice | Phaser.GameObjects.TileSprite[];

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    props: AssetPanelProps,
  ) {
    super(scene, x, y, { ...props, backgroundAlpha: 0 });
    if (props.frameMode === "tile-nine") {
      this.frame = this.createTiledFrame(scene, props);
      this.add(this.frame);
      return;
    }
    const [left, right, top, bottom] = this.margins(props.sliceMargins);
    this.frame = scene.add.nineslice(
      0,
      0,
      props.textureKey,
      0,
      props.width,
      props.height,
      left,
      right,
      top,
      bottom,
    );
    this.addAt(this.frame, 0);
  }

  private createTiledFrame(
    scene: Phaser.Scene,
    props: AssetPanelProps,
  ): Phaser.GameObjects.TileSprite[] {
    const texture = scene.textures.get(props.textureKey);
    const tiles: Phaser.GameObjects.TileSprite[] = [];
    const xBands = [
      [0, 128],
      [192, 64],
      [320, 128],
    ] as const;
    const yBands = [
      [0, 128],
      [192, 64],
      [320, 128],
    ] as const;
    const xDest = [0, 128, props.width - 128];
    const yDest = [0, 128, props.height - 128];
    const widths = [128, props.width - 256, 128];
    const heights = [128, props.height - 256, 128];

    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 3; col++) {
        const frame = `asset-panel-${row}-${col}`;
        const [sx, sw] = xBands[col];
        const [sy, sh] = yBands[row];
        if (!texture.has(frame)) texture.add(frame, 0, sx, sy, sw, sh);
        tiles.push(
          scene.add.tileSprite(
            -props.width / 2 + xDest[col] + widths[col] / 2,
            -props.height / 2 + yDest[row] + heights[row] / 2,
            widths[col],
            heights[row],
            props.textureKey,
            frame,
          ),
        );
      }
    return tiles;
  }

  private margins(
    value: AssetPanelProps["sliceMargins"],
  ): [number, number, number, number] {
    if (Array.isArray(value)) return value;
    const size = value ?? 48;
    return [size, size, size, size];
  }
}
