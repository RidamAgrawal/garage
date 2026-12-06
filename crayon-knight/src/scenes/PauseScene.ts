import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { PauseController } from "@/ui/controllers/PauseController";
import { GameConfig } from "@/config/GameConfig";

const PANEL_WIDTH = 420;
const PANEL_HEIGHT = 390;
const WOOD_TABLE_WIDTH = PANEL_WIDTH - 88;
const WOOD_TABLE_HEIGHT = PANEL_HEIGHT - 80;
const INNER_HORIZONTAL_PADDING = 18;
const INNER_VERTICAL_PADDING = 24;
const INNER_WIDTH = WOOD_TABLE_WIDTH - 2 * INNER_HORIZONTAL_PADDING;
const INNER_HEIGHT = WOOD_TABLE_HEIGHT - 2 * INNER_VERTICAL_PADDING;
const CLOSE_ICON_SIZE = 44;
const RIBBON_HEIGHT = 64;
const RIBBON_WIDTH = INNER_WIDTH - CLOSE_ICON_SIZE;
const RIBBON_OFFSET_Y = -WOOD_TABLE_HEIGHT / 2 + RIBBON_HEIGHT / 2 + INNER_VERTICAL_PADDING;
const BUTTON_WIDTH = 280;
const BUTTON_HEIGHT = 56;
const BUTTON_GAP = 14;
const BUTTON_GROUP_HEIGHT = 2 * BUTTON_HEIGHT + BUTTON_GAP;
const BUTTON_GROUP_TOP = RIBBON_OFFSET_Y + RIBBON_HEIGHT / 2 + 24;
const BUTTON_CONTENT_BOTTOM = WOOD_TABLE_HEIGHT / 2 - INNER_VERTICAL_PADDING;
const BUTTON_GROUP_OFFSET_Y = BUTTON_GROUP_TOP + (BUTTON_CONTENT_BOTTOM - BUTTON_GROUP_TOP - BUTTON_GROUP_HEIGHT) / 2;

export class PauseScene extends Phaser.Scene {
  private controller?: PauseController;
  private isDebug = Boolean(GameConfig.physics?.arcade?.debug || this.physics?.world?.drawDebug);

  constructor() {
    super({ key: SceneKeys.PAUSE });
  }

  private onEsc = (): void => {
    if (this.scene.isActive(SceneKeys.OPTIONS)) return;
    this.controller?.resume();
  };

  create(): void {
    const { width, height } = this.scale;
    this.add
      .rectangle(0, 0, width, height, 0x000000, 0.58)
      .setOrigin(0)
      .setInteractive();
    const cx = width / 2;
    const cy = height / 2;
    new AssetPanel(this, cx, cy, {
      width: PANEL_WIDTH,
      height: PANEL_HEIGHT,
      textureKey: "woodTable",
      frameMode: "tile-nine",
    });

    if (this.isDebug) {
      this.add.rectangle(cx, cy, WOOD_TABLE_WIDTH, WOOD_TABLE_HEIGHT, 0x000000, 0.08)
        .setStrokeStyle(2, 0x00ff00, 1);
      this.add.rectangle(cx, cy, INNER_WIDTH, INNER_HEIGHT, 0x000000, 0.08)
        .setStrokeStyle(2, 0x00ffff, 1);
    }

    const ribbonY = cy + RIBBON_OFFSET_Y;
    const ribbon = new RibbonHeader(this, cx - CLOSE_ICON_SIZE / 2, ribbonY, {
      width: RIBBON_WIDTH,
      text: "PAUSED",
    });
    const closeX = cx + INNER_WIDTH / 2 - CLOSE_ICON_SIZE / 2;
    const close = new AssetButton(this, closeX, ribbonY, {
      label: "",
      width: CLOSE_ICON_SIZE,
      height: CLOSE_ICON_SIZE,
      noBackground: true,
      iconKey: "closeIcon",
      iconSize: 36,
      interactiveProps: { useHandCursor: true },
    }).on("click", () => this.controller?.resume());

    const firstButtonY = cy + BUTTON_GROUP_OFFSET_Y + BUTTON_HEIGHT / 2;
    const secondButtonY = firstButtonY + BUTTON_HEIGHT + BUTTON_GAP;
    this.controller = new PauseController(this);
    const optionsButton = new AssetButton(this, cx, firstButtonY, {
      label: "OPTIONS",
      width: BUTTON_WIDTH,
      height: BUTTON_HEIGHT,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    }).on("click", () => this.controller?.options());
    const mainMenuButton = new AssetButton(this, cx, secondButtonY, {
      label: "MAIN MENU",
      width: BUTTON_WIDTH,
      height: BUTTON_HEIGHT,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    }).on("click", () => this.controller?.mainMenu());

    if (this.isDebug) {
      for (const object of [ribbon, close, optionsButton, mainMenuButton]) {
        const bounds = object.getBounds();
        this.add.rectangle(bounds.x, bounds.y, bounds.width, bounds.height, 0x000000, 0.08)
          .setOrigin(0)
          .setStrokeStyle(2, 0xff00ff, 1);
      }
    }

    this.input.keyboard?.on("keydown-ESC", this.onEsc);
    this.events.once("shutdown", this.shutdown, this);
  }

  shutdown(): void {
    this.input.keyboard?.off("keydown-ESC", this.onEsc);
    this.controller = undefined;
  }
}
