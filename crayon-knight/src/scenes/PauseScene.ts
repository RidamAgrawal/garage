import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { PauseController } from "@/ui/controllers/PauseController";

export class PauseScene extends Phaser.Scene {
  private controller?: PauseController;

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
    new AssetPanel(this, width / 2, height / 2, {
      width: 420,
      height: 390,
      textureKey: "woodTable",
      frameMode: "tile-nine",
    });
    new AssetButton(this, width / 2 + 184, height / 2 - 166, {
      label: "",
      width: 44,
      height: 44,
      noBackground: true,
      iconKey: "closeIcon",
      iconSize: 36,
      interactiveProps: { useHandCursor: true },
    }).on("click", () => this.controller?.resume());
    new RibbonHeader(this, width / 2, height / 2 - 145, {
      width: 128,
      text: "PAUSED",
    });
    this.controller = new PauseController(this);
    new AssetButton(this, width / 2, height / 2 + 15, {
      label: "OPTIONS",
      width: 280,
      height: 56,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    }).on("click", () => this.controller?.options());
    new AssetButton(this, width / 2, height / 2 + 85, {
      label: "MAIN MENU",
      width: 280,
      height: 56,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    }).on("click", () => this.controller?.mainMenu());
    this.input.keyboard?.on("keydown-ESC", this.onEsc);
    this.events.once("shutdown", this.shutdown, this);
  }

  shutdown(): void {
    this.input.keyboard?.off("keydown-ESC", this.onEsc);
    this.controller = undefined;
  }
}
