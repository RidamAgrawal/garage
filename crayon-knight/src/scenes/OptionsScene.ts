import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { ProgressBar } from "@/ui/primitives/ProgressBar";
import { OptionsController } from "@/ui/controllers/OptionsController";
import { GameText } from "@/ui/GameText";

export class OptionsScene extends Phaser.Scene {
  private controller = new OptionsController();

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
      width: 500,
      height: 440,
      textureKey: "woodTable",
      frameMode: "tile-nine",
    });
    new RibbonHeader(this, cx, height / 2 - 175, {
      width: 420,
      text: "OPTIONS",
    });
    const rows = [
      { label: "MUSIC", key: "musicVolume" as const, y: height / 2 - 85 },
      { label: "SFX", key: "sfxVolume" as const, y: height / 2 - 10 },
    ];
    for (const row of rows) {
      const value = settings[row.key];
      const rowLabel = new GameText(this, cx - 195, row.y, row.label, {
        textType: "bitmap",
        fontKey: "medievalSharp",
        fontSize: 18,
        color: "#302319",
      });
      rowLabel.textObj.setOrigin(0, 0.5);
      new AssetButton(this, cx - 75, row.y, {
        label: "-",
        width: 42,
        height: 42,
        textureKey: "Button_Blue",
      }).on("click", () => this.adjust(row.key, -0.1, bar));
      const bar = new ProgressBar(this, cx - 42, row.y, {
        value: value * 10,
        max: 10,
        width: 150,
        height: 18,
        segments: 10,
        fillColor: 0x4e91d9,
      });
      new AssetButton(this, cx + 140, row.y, {
        label: "+",
        width: 42,
        height: 42,
        textureKey: "Button_Blue",
      }).on("click", () => this.adjust(row.key, 0.1, bar));
    }
    const mute = new AssetButton(this, cx, height / 2 + 65, {
      label: settings.muted ? "MUTED" : "SOUND ON",
      width: 210,
      height: 50,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    });
    mute.on("click", () => {
      this.controller.update({ muted: !this.controller.settings.muted });
      mute.setProps({
        label: this.controller.settings.muted ? "MUTED" : "SOUND ON",
      });
    });
    if (this.scale.fullscreen.available)
      new AssetButton(this, cx, height / 2 + 125, {
        label: "FULLSCREEN",
        width: 210,
        height: 50,
        textureKey: "Button_Blue_3Slides",
        mode: "three-slice",
      }).on("click", () => this.scale.toggleFullscreen());
    new AssetButton(this, cx + 220, height / 2 - 190, {
      label: "",
      width: 44,
      height: 44,
      noBackground: true,
      iconKey: "closeIcon",
      iconSize: 36,
      interactiveProps: { useHandCursor: true },
    }).on("click", () => this.scene.stop(SceneKeys.OPTIONS));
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
