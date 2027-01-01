import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { EventKeys } from "@/constants/EventKeys";
import { EventBus } from "@/events/EventBus";
import { AssetProgressBar } from "@/ui/primitives/AssetProgressBar";
import { GoldDisplay } from "@/ui/components/GoldDisplay";
import { ChatPanel } from "@/ui/components/ChatPanel";
import { TouchPad } from "@/ui/components/TouchPad";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { HudController } from "@/ui/controllers/HudController";
import { multiplayerController } from "@/ui/controllers/MultiplayerController";
import { RoomChatController } from "@/ui/controllers/RoomChatController";
import { TouchInputController } from "@/ui/controllers/TouchInputController";
import { CURSORS } from "@/ui/Cursors";
import { PLAYER_CONFIG } from "@/config/BalanceConfig";
import { GameText } from "@/ui/GameText";
import { GameConfig } from "@/config/GameConfig";
import { UITheme } from "@/ui/core/UITheme";

/**
 * UI Scene
 * Heads Up Display (HUD) for the game. Runs in parallel.
 * EventBus ke through communication karta hai.
 */
export class UIScene extends Phaser.Scene {
  private isDebug = Boolean(
    GameConfig.physics?.arcade?.debug || this.physics?.world?.drawDebug,
  );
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
  private chatPanel?: ChatPanel;
  private chatButton?: AssetButton;
  private chatController?: RoomChatController;
  private loadingLabel?: Phaser.GameObjects.Text;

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
      this.loadingLabel?.setPosition(width / 2, height * 0.25).setScale(unit);
      if (this.chatPanel && this.chatButton) {
        const spacing = 2 * radius + 8 * unit;
        this.chatButton.setProps({
          width: 2 * radius,
          height: 2 * radius,
          iconSize: radius * 1.2,
        });
        this.chatButton.setPosition(
          pause.x - spacing * (this.fullscreenButton ? 2 : 1),
          pause.y,
        );
        const compact = this.touchPad && height < 480 * unit;
        this.chatPanel.setProps({ height: compact ? 296 : 320 });
        const bottom = (compact ? 132 : this.touchPad ? 160 : 36) * unit;
        const availableWidth =
          width > height ? width / 2 - 48 * unit : width - 32 * unit;
        const scale = Math.min(
          unit,
          availableWidth / this.chatPanel.width,
          Math.max(0.5, (height - 104 - bottom) / this.chatPanel.height),
        );
        this.chatPanel
          .setScale(scale)
          .setPosition(
            16 * unit + this.chatPanel.displayWidth / 2,
            height - bottom - this.chatPanel.displayHeight / 2,
          );
      }
    };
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
    const state = multiplayerController.currentState;
    if (state.status === "connected" && state.room.phase !== "lobby") {
      this.createChat();
      if (state.room.phase === "loading") {
        this.loadingLabel = this.add
          .text(0, 0, "", {
            fontFamily: UITheme.fonts.body,
            fontSize: 18,
            fontStyle: "bold",
            color: "#fff2cb",
            backgroundColor: "#302319",
            padding: { x: 12, y: 8 },
          })
          .setOrigin(0.5);
        EventBus.on(
          EventKeys.MULTIPLAYER_STATE_CHANGED,
          this.syncLoading,
          this,
        );
        this.syncLoading();
      }
    }
    this.onResize();
    this.scale.on("resize", this.onResize);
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

  private syncLoading(): void {
    const state = multiplayerController.currentState;
    const loading =
      state.status === "connected" && state.room.phase === "loading";
    this.pauseButton?.setProps({ disabled: loading });
    if (loading) {
      this.loadingLabel?.setText(
        multiplayerController.localWorldReady
          ? "Waiting for other players…"
          : "Loading terrain…",
      );
    } else {
      this.loadingLabel?.destroy();
      this.loadingLabel = undefined;
      EventBus.off(EventKeys.MULTIPLAYER_STATE_CHANGED, this.syncLoading, this);
    }
  }

  shutdown() {
    EventBus.off(EventKeys.MULTIPLAYER_STATE_CHANGED, this.syncLoading, this);
    this.loadingLabel = undefined;
    if (this.chatPanel) {
      this.input.keyboard?.off("keydown-ENTER", this.openChat, this);
      EventBus.emit(EventKeys.CHAT_FOCUS_CHANGED, false);
      this.chatController?.destroy();
      this.chatPanel.destroy();
      this.chatButton?.destroy();
      this.chatController = undefined;
      this.chatPanel = undefined;
      this.chatButton = undefined;
    }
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
      this.debugGraphics?.strokeRect(
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
      );
    });
  };

  private createChat(): void {
    const panel = new ChatPanel(this, 0, 0, {
      width: 520,
      height: 320,
      messages: [],
      disabled: true,
    }).setVisible(false);
    this.chatPanel = panel;
    this.chatController = new RoomChatController(panel);
    panel.on("focus", () => EventBus.emit(EventKeys.CHAT_FOCUS_CHANGED, true));
    panel.on("blur", () => EventBus.emit(EventKeys.CHAT_FOCUS_CHANGED, false));
    panel.on("cancel", this.closeChat, this);
    this.chatButton = new AssetButton(this, 0, 0, {
      iconKey: "chatIcon",
      width: 48,
      height: 48,
      textureKey: "SmallBlueRoundButton_Regular",
      mode: "image",
      interactiveProps: { cursor: CURSORS.hand },
    });
    this.chatButton.on("click", () => {
      if (panel.visible) this.closeChat();
      else this.openChat();
    });
    this.input.keyboard?.on("keydown-ENTER", this.openChat, this);
  }

  private openChat(): void {
    if (
      !this.chatPanel ||
      !this.scene.isActive(SceneKeys.GAME) ||
      this.scene.isActive(SceneKeys.PAUSE)
    )
      return;
    this.chatPanel.setVisible(true);
    this.chatPanel.setProps({ disabled: false });
    this.chatButton?.setProps({ iconKey: "chatOffIcon" });
    this.chatPanel.focus();
  }

  private closeChat(): void {
    this.chatPanel?.blur();
    this.chatPanel?.setProps({ disabled: true });
    this.chatPanel?.setVisible(false);
    this.chatButton?.setProps({ iconKey: "chatIcon" });
  }
}
