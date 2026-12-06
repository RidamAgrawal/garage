import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { GameConfig } from "@/config/GameConfig";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { ProgressBar } from "@/ui/primitives/ProgressBar";
import { OptionsController } from "@/ui/controllers/OptionsController";
import { GameText } from "@/ui/GameText";

const PANEL_HEIGHT = 440;
const PANEL_WIDTH = 500;
function woodTableWidth() {
  return PANEL_WIDTH - 88;
}
function woodTableheight() {
  return PANEL_HEIGHT - 80;
}
// inside woodTable left padding and right padding are 18 units and top and bottom padding 24
const INNER_WOODTABLE_HORIZONTAL_PADDING = 18;
const INNER_WOODTABLE_VETICAL_PADDING = 24;
const INNER_WOODTABLE_WIDTH = woodTableWidth() - 2 * INNER_WOODTABLE_HORIZONTAL_PADDING;
const CLOSE_ICON_SIZE = 44;
const RIBBON_TITLE_WIDTH = INNER_WOODTABLE_WIDTH - CLOSE_ICON_SIZE;
const RIBBON_TITLE_HEIGHT = 64;
const RIBBON_TITLE_OFFSET_Y = - (woodTableheight() / 2) + RIBBON_TITLE_HEIGHT / 2 + INNER_WOODTABLE_VETICAL_PADDING;
const ROW_CONTAINER_HEIGHT = 42;
const ROW_CONTAINER_OFFSET_Y = - (woodTableheight() / 2) + RIBBON_TITLE_HEIGHT + INNER_WOODTABLE_VETICAL_PADDING;

const FULLSCREEN_MENU_BTN_HEIGHT = 50;
const FULLSCREEN_BTN_OFFSETY = woodTableheight() / 2 - INNER_WOODTABLE_VETICAL_PADDING - FULLSCREEN_MENU_BTN_HEIGHT / 2;
const FULLSCREEN_MENU_BTN_GAP = 16;
const MUTE_BTN_OFFSETY = FULLSCREEN_BTN_OFFSETY - FULLSCREEN_MENU_BTN_HEIGHT - FULLSCREEN_MENU_BTN_GAP;

export class OptionsScene extends Phaser.Scene {
  private controller = new OptionsController();
  private isDebug = Boolean(GameConfig.physics?.arcade?.debug || this.physics?.world?.drawDebug);
  constructor() {
    super({ key: SceneKeys.OPTIONS });
  }

  private onEsc = (): void => {
    this.scene.stop(SceneKeys.OPTIONS);
  };

  create(): void {
    this.controller = new OptionsController();
    const { width, height } = this.scale;
    const cx = width / 2;
    const settings = this.controller.settings;
    this.add
      .rectangle(0, 0, width, height, 0x000000, 0.55)
      .setOrigin(0)
      .setInteractive();
    new AssetPanel(this, cx, height / 2, {
      width: PANEL_WIDTH,
      height: PANEL_HEIGHT,
      textureKey: "woodTable",
      frameMode: "tile-nine",
    });
    // leaving wood table area of 412 x 360
    if (this.isDebug) this.add.rectangle(cx, height/2, woodTableWidth(), woodTableheight(), 0x000000, 0.15).setStrokeStyle(2, 0x00ff00, 1);
    new RibbonHeader(this, cx - CLOSE_ICON_SIZE/2, height / 2 + RIBBON_TITLE_OFFSET_Y, {
      width: RIBBON_TITLE_WIDTH,
      text: "OPTIONS",
    });
    if (this.isDebug) this.add.rectangle(cx - CLOSE_ICON_SIZE/2, height / 2 + RIBBON_TITLE_OFFSET_Y, RIBBON_TITLE_WIDTH, 64, 0x000000, 0.15).setStrokeStyle(2, 0x0000ff, 1);
    const rows = [
      { label: "MUSIC", key: "musicVolume" as const, y: height / 2 + ROW_CONTAINER_OFFSET_Y },
      { label: "SFX", key: "sfxVolume" as const, y: height / 2 - 10 },
    ];
    for (const row of rows) {
      const value = settings[row.key];
      const rowLabel = new GameText(this, 10, ROW_CONTAINER_HEIGHT / 2, row.label, {
        textType: "bitmap",
        fontKey: "medievalSharp",
        fontSize: 18,
        color: "#302319",
      });
      rowLabel.textObj.setOrigin(0, 0.5);
      const incrementBtn = new AssetButton(this, 20 + 90, ROW_CONTAINER_HEIGHT / 2, {
        label: "-",
        width: 42,
        height: 42,
        textureKey: "Button_Blue",
      }).on("click", () => this.adjust(row.key, -0.1, bar));
      const bar = new ProgressBar(this, 30 + 90 + 42, ROW_CONTAINER_HEIGHT / 2, {
        value: value * 10,
        max: 10,
        width: 150,
        height: 18,
        segments: 10,
        fillColor: 0x8cc3c4,
      });
      const decrementBtn = new AssetButton(this, INNER_WOODTABLE_WIDTH - 10 - ROW_CONTAINER_HEIGHT / 2, ROW_CONTAINER_HEIGHT / 2, {
        label: "+",
        width: 42,
        height: 42,
        textureKey: "Button_Blue",
      }).on("click", () => this.adjust(row.key, 0.1, bar));
      const rowContainer = this.add
        .container(cx - INNER_WOODTABLE_WIDTH / 2, row.y, [rowLabel.textObj, incrementBtn, bar, decrementBtn])
        
      rowContainer.setSize(INNER_WOODTABLE_WIDTH, ROW_CONTAINER_HEIGHT);
      if (this.isDebug) {
        const bounds = [rowContainer.getBounds(), bar.getBounds(), rowLabel.textObj.getBounds(), incrementBtn.getBounds(), decrementBtn.getBounds()];
        bounds.forEach((bound) => {
          this.add
          .rectangle(
            bound.x,
            bound.y,
            bound.width,
            bound.height,
            0x0000ff,
            0.15,
          )
          .setOrigin(0)
          .setStrokeStyle(2, 0xff00ff, 1);
        });
      }
    }
    const mute = new AssetButton(this, cx, height / 2  + MUTE_BTN_OFFSETY, {
      label: settings.muted ? "MUTED" : "SOUND ON",
      width: 210,
      height: FULLSCREEN_MENU_BTN_HEIGHT,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    });
    if (this.isDebug) this.add.rectangle(cx, height / 2 + MUTE_BTN_OFFSETY,210,FULLSCREEN_MENU_BTN_HEIGHT, 0x0000ff, 0.15).setStrokeStyle(2, 0xff00ff, 1);
    mute.on("click", () => {
      this.controller.update({ muted: !this.controller.settings.muted });
      mute.setProps({
        label: this.controller.settings.muted ? "MUTED" : "SOUND ON",
      });
    });
    if (this.scale.fullscreen.available) {
      new AssetButton(this, cx, height / 2 + FULLSCREEN_BTN_OFFSETY, {
        label: "FULLSCREEN",
        width: 210,
        height: FULLSCREEN_MENU_BTN_HEIGHT,
        textureKey: "Button_Blue_3Slides",
        mode: "three-slice",
      }).on("click", () => this.scale.toggleFullscreen());

      if (this.isDebug) this.add.rectangle(cx, height / 2 + FULLSCREEN_BTN_OFFSETY,210,FULLSCREEN_MENU_BTN_HEIGHT, 0x000000, 0.15).setStrokeStyle(2, 0xff00ff, 1);
    }
    new AssetButton(this, cx + (woodTableWidth() / 2 - 18 -  CLOSE_ICON_SIZE / 2), height / 2 + RIBBON_TITLE_OFFSET_Y, {
      label: "",
      width: 44,
      height: 44,
      noBackground: true,
      iconKey: "closeIcon",
      iconSize: 36,
      interactiveProps: { useHandCursor: true },
    }).on("click", () => this.scene.stop(SceneKeys.OPTIONS));
    if (this.isDebug) this.add.rectangle(cx + (woodTableWidth()/2 - 18 -  CLOSE_ICON_SIZE / 2), height / 2 + RIBBON_TITLE_OFFSET_Y,CLOSE_ICON_SIZE,CLOSE_ICON_SIZE, 0x000000, 0.15).setStrokeStyle(2, 0xff00ff, 1);
    this.input.keyboard?.on("keydown-ESC", this.onEsc);
    this.events.once("shutdown", this.shutdown, this);
  }

  private adjust(
    key: "musicVolume" | "sfxVolume",
    delta: number,
    bar: ProgressBar,
  ): void {
    const value = Phaser.Math.Clamp(
      this.controller.settings[key] + delta,
      0,
      1,
    );
    this.controller.update({ [key]: value });
    bar.setProps({ value: value * 10 });
  }

  shutdown(): void {
    this.input.keyboard?.off("keydown-ESC", this.onEsc);
  }
}
