import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { AssetProgressBar } from "@/ui/primitives/AssetProgressBar";
import { GoldDisplay } from "@/ui/components/GoldDisplay";
import { TouchPad } from "@/ui/components/TouchPad";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { HudController } from "@/ui/controllers/HudController";
import { TouchInputController } from "@/ui/controllers/TouchInputController";
import { CURSORS } from "@/ui/Cursors";
import { PLAYER_CONFIG } from "@/config/BalanceConfig";
import { GameText } from "@/ui/GameText";
import { GameConfig } from "@/config/GameConfig";

/**
 * UI Scene
 * Heads Up Display (HUD) for the game. Runs in parallel.
 * EventBus ke through communication karta hai.
 */
export class UIScene extends Phaser.Scene {
  private isDebug = Boolean(GameConfig.physics?.arcade?.debug || this.physics?.world?.drawDebug);
  private healthBar!: AssetProgressBar;
  private goldDisplay!: GoldDisplay;
  private hudController?: HudController;
  private touchPad?: TouchPad;
  private touchController?: TouchInputController;
  private pauseButton?: AssetButton;
  private fullscreenButton?: AssetButton;
  private onResize?: () => void;
  private debugGraphics?: Phaser.GameObjects.Graphics;
  private debugTargets: Array<{ getBounds: () => Phaser.Geom.Rectangle }> = [];

  constructor() {
    super({ key: SceneKeys.UI });
  }

  create() {
    // Create UI components at fixed positions
    this.healthBar = new AssetProgressBar(this, 20, 20, {
      variant: "BigBar",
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
    score.textObj.setOrigin(0, 0.5);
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
    if (this.isDebug) {
      this.debugTargets = [
        this.healthBar,
        this.goldDisplay,
        score.textObj,
        pause,
        ...(this.fullscreenButton ? [this.fullscreenButton] : []),
      ];
      this.debugGraphics = this.add.graphics().setDepth(1000);
      this.scale.on("resize", this.syncDebugBounds);
      this.syncDebugBounds();
    }

    // UI scene ka camera game world ko follow nahi karega
    // Yeh fixed position pe rahega — HUD style
    this.cameras.main.setScroll(0, 0);

    this.events.once("shutdown", this.shutdown, this);
  }

  shutdown() {
    if (this.onResize) this.scale.off("resize", this.onResize);
    this.scale.off("resize", this.syncDebugBounds);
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
      button.setPosition(width - 36 * unit - 2 * radius - 8 * unit, 36 * unit);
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

  private syncDebugBounds = (): void => {
    if (!this.debugGraphics) return;
    const colors = [0xff0000, 0xffff00, 0x00ffff, 0xff00ff, 0xff8800];
    this.debugGraphics.clear();
    this.debugTargets.forEach((target, index) => {
      const bounds = target.getBounds();
      this.debugGraphics?.lineStyle(2, colors[index % colors.length], 1);
      this.debugGraphics?.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
    });
  };
}
