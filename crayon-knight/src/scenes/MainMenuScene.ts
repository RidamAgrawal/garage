import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { CURSORS } from "@/ui/Cursors";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { AssetButton } from "@/ui/primitives/AssetButton";

/**
 * Main Menu Scene
 * Title screen jahan se user game start karta hai.
 */
export class MainMenuScene extends Phaser.Scene {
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
    this.add
      .nineslice(
        centreX,
        centreY - 220,
        "Ribbon_Blue_3Slides",
        0,
        400,
        64,
        64,
        64,
        0,
        0,
      )
      .setScale(2);

    this.add.image(centreX, centreY - 236, "logoWordmark");

    new AssetPanel(this, centreX, centreY, {
      height: 416,
      textureKey: 'woodTable',
      width: 720,
      frameMode: "tile-nine",
    });

    new AssetButton(this, centreX, centreY - 40, {
      label: 'NEW GAME',
      height: 64,
      width: 320,
      textureKey: 'Button_Blue_3Slides',
      mode: "three-slice",
      interactiveProps: { cursor: CURSORS.hand },
    }).on("click", () => this.scene.start(SceneKeys.GAME));
    new AssetButton(this, centreX, centreY + 40, {
      label: "OPTIONS",
      width: 320,
      height: 64,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      interactiveProps: { cursor: CURSORS.hand },
    }).on("click", () => {
      if (this.scene.isActive(SceneKeys.OPTIONS)) return;
      this.scene.launch(SceneKeys.OPTIONS, { callerKey: SceneKeys.MAIN_MENU });
    });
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
