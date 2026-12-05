import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { ProgressBar } from "@/ui/primitives/ProgressBar";
import { GoldDisplay } from "@/ui/components/GoldDisplay";
import { TouchPad } from "@/ui/components/TouchPad";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { HudController } from "@/ui/controllers/HudController";
import { TouchInputController } from "@/ui/controllers/TouchInputController";
import { CURSORS } from "@/ui/Cursors";
import { PLAYER_CONFIG } from "@/config/BalanceConfig";
import { GameText } from "@/ui/GameText";

/**
 * UI Scene
 * Heads Up Display (HUD) for the game. Runs in parallel.
 * EventBus ke through communication karta hai.
 */
export class UIScene extends Phaser.Scene {
  private healthBar!: ProgressBar;
  private goldDisplay!: GoldDisplay;
  private hudController?: HudController;
  private touchPad?: TouchPad;
  private touchController?: TouchInputController;
  private pauseButton?: AssetButton;
  private fullscreenButton?: AssetButton;
  private onResize?: () => void;

  constructor() {
    super({ key: SceneKeys.UI });
  }

  create() {
    // Create UI components at fixed positions
    this.healthBar = new ProgressBar(this, 20, 20, {
      value: PLAYER_CONFIG.maxHp,
      max: PLAYER_CONFIG.maxHp,
      width: 192,
      height: 28,
      fillColor: 0xd94b4b,
    });
    this.goldDisplay = new GoldDisplay(this, 20, 50);
    const score = new GameText(this, 20, 76, "SCORE 0", {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 16,
      color: "#ffffff",
    });
    const pause = new AssetButton(this, 0, 0, {
      label: "",
      iconKey: "pauseIcon",
      iconPosition: { x: 0, y: 0 },
      width: 48,
      height: 48,
      textureKey: "SmallBlueRoundButton_Regular",
      mode: "image",
      stateTextures: {
        normal: "SmallBlueRoundButton_Regular",
        pressed: "SmallBlueRoundButton_Pressed",
        disabled: "SmallBlueRoundButton_Disabled_Regular",
      },
      hitScale: 0.75,
      backgroundColor: 0x245d84,
      borderRadius: 24,
      interactiveProps: {
        cursor: CURSORS.hand,
      },
    });
    this.pauseButton = pause;
    this.onResize = () => {
      const { width, height } = this.scale;
      const unit = this.scale.displayScale.x || 1;
      const radius = Phaser.Math.Clamp(
        Math.min(width, height) * 0.055,
        24 * unit,
        32 * unit,
      );
      pause.setProps({
        width: 2 * radius,
        height: 2 * radius,
        iconSize: radius * 0.75,
      });
      pause.setPosition(width - 36 * unit, 36 * unit);
    };
    this.onResize();
    this.scale.on("resize", this.onResize);
    this.hudController = new HudController(
      this.healthBar,
      this.goldDisplay,
      score.textObj,
      pause,
    );
    if (TouchPad.isTouchDevice()) {
      this.touchPad = new TouchPad(this);
      this.touchController = new TouchInputController(this.touchPad);
    }
    this.addFullscreenButton();

    // UI scene ka camera game world ko follow nahi karega
    // Yeh fixed position pe rahega — HUD style
    this.cameras.main.setScroll(0, 0);

    this.events.once("shutdown", this.shutdown, this);
  }

  shutdown() {
    if (this.onResize) this.scale.off("resize", this.onResize);
    this.hudController?.destroy();
    this.touchController?.destroy();
    this.healthBar?.destroy();
    this.goldDisplay?.destroy();
    this.pauseButton?.destroy();
    this.fullscreenButton?.destroy();
    this.touchPad?.destroy();
  }

  private addFullscreenButton(): void {
    if (!this.scale.fullscreen.available) return;
    const button = new AssetButton(this, 0, 0, {
      label: "",
      iconKey: "maximize",
      iconPosition: { x: 0, y: 0 },
      iconSize: 24,
      width: 48,
      height: 48,
      textureKey: "SmallBlueRoundButton_Regular",
      mode: "image",
      stateTextures: {
        normal: "SmallBlueRoundButton_Regular",
        pressed: "SmallBlueRoundButton_Pressed",
      },
      hitScale: 0.75,
      interactiveProps: { cursor: CURSORS.hand },
    });
    this.fullscreenButton = button;
    const syncIcon = (): void =>
      button.setProps({
        iconKey: this.scale.isFullscreen ? "minimize" : "maximize",
      });
    const place = (): void => {
      const { width, height } = this.scale;
      const unit = this.scale.displayScale.x || 1;
      const radius = Phaser.Math.Clamp(
        Math.min(width, height) * 0.055,
        24 * unit,
        32 * unit,
      );
      button.setProps({
        width: 2 * radius,
        height: 2 * radius,
        iconSize: radius * 0.75,
      });
      button.setPosition(width - 3 * radius, 36 * unit);
    };
    place();
    this.scale.on("resize", place);
    this.scale.on("enterfullscreen", syncIcon);
    this.scale.on("leavefullscreen", syncIcon);
    button.on("click", () => this.scale.toggleFullscreen());
    this.events.once("shutdown", () => {
      this.scale.off("resize", place);
      this.scale.off("enterfullscreen", syncIcon);
      this.scale.off("leavefullscreen", syncIcon);
    });
  }
}
