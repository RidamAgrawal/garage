import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { CURSORS } from "@/ui/Cursors";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { GameConfig } from "@/config/GameConfig";

const PANEL_WIDTH = 720;
const PANEL_HEIGHT = 416;
const MENU_BUTTON_WIDTH = 320;
const MENU_BUTTON_HEIGHT = 64;
const MENU_BUTTON_GAP = 16;
const MENU_BUTTON_GROUP_HEIGHT = 2 * MENU_BUTTON_HEIGHT + MENU_BUTTON_GAP;
const MENU_BUTTON_FIRST_OFFSET = -MENU_BUTTON_GROUP_HEIGHT / 2 + MENU_BUTTON_HEIGHT / 2;
const MENU_BUTTON_SECOND_OFFSET = MENU_BUTTON_FIRST_OFFSET + MENU_BUTTON_HEIGHT + MENU_BUTTON_GAP;
const HEADER_WIDTH = 400;
const HEADER_SCALE = 2;
const HEADER_Y_OFFSET = -220;
const LOGO_Y_OFFSET = -236;

/**
 * Main Menu Scene
 * Title screen jahan se user game start karta hai.
 */
export class MainMenuScene extends Phaser.Scene {
  private isDebug = Boolean(GameConfig.physics?.arcade?.debug || this.physics?.world?.drawDebug);

  constructor() {
    super({ key: SceneKeys.MAIN_MENU });
  }

  create() {
    const { width, height } = this.cameras.main;
    const centreX = width / 2;
    const centreY = height / 2;

    // Background
    this.cameras.main.setBackgroundColor("#47aba9");
    this.tiledBackground("Carved_9Slides", width, height);

    // title
    const ribbon = new RibbonHeader(this, centreX, centreY + HEADER_Y_OFFSET, {
      width: HEADER_WIDTH,
      text: "",
    }).setScale(HEADER_SCALE);

    const logo = this.add.image(centreX, centreY + LOGO_Y_OFFSET, "logoWordmark");

    const panel = new AssetPanel(this, centreX, centreY, {
      height: PANEL_HEIGHT,
      textureKey: "woodTable",
      width: PANEL_WIDTH,
      frameMode: "tile-nine",
    });

    const newGame = new AssetButton(this, centreX, centreY + MENU_BUTTON_FIRST_OFFSET, {
      label: "NEW GAME",
      height: MENU_BUTTON_HEIGHT,
      width: MENU_BUTTON_WIDTH,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      interactiveProps: { cursor: CURSORS.hand },
    }).on("click", () => this.scene.start(SceneKeys.GAME));
    const options = new AssetButton(this, centreX, centreY + MENU_BUTTON_SECOND_OFFSET, {
      label: "OPTIONS",
      width: MENU_BUTTON_WIDTH,
      height: MENU_BUTTON_HEIGHT,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      interactiveProps: { cursor: CURSORS.hand },
    }).on("click", () => {
      if (this.scene.isActive(SceneKeys.OPTIONS)) return;
      this.scene.launch(SceneKeys.OPTIONS, { callerKey: SceneKeys.MAIN_MENU });
    });

    if (this.isDebug) {
      const bounds = this.add.graphics().setDepth(1000);
      bounds.lineStyle(2, 0x00ff00, 1);
      bounds.strokeRect(centreX - (PANEL_WIDTH - 88) / 2, centreY - (PANEL_HEIGHT - 80) / 2, PANEL_WIDTH - 88, PANEL_HEIGHT - 80);
      for (const [index, object] of [panel, ribbon, logo, newGame, options].entries()) {
        const rect = object.getBounds();
        bounds.lineStyle(2, [0xff00ff, 0x00ffff, 0xffff00, 0xff8800, 0xff0000][index], 1);
        bounds.strokeRect(rect.x, rect.y, rect.width, rect.height);
      }
    }
  }

  private tiledBackground(key: string, w: number, h: number): void {
    const tex = this.textures.get(key);
    const xs = [0, 64, w - 64],
      ws = [64, w - 128, 64];
    const ys = [0, 64, h - 64],
      hs = [64, h - 128, 64];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const f = `${r}${c}`;
        if (!tex.has(f)) tex.add(f, 0, 64 * c, 64 * r, 64, 64);
        this.add.tileSprite(xs[c], ys[r], ws[c], hs[r], key, f).setOrigin(0);
      }
    }
  }
}
