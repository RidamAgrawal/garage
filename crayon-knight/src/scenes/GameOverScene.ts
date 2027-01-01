import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { GameText } from "@/ui/GameText";
import { runState } from "@/state/RunState";
import { CloudSaveController } from "@/ui/controllers/CloudSaveControllers";
import { PLAYER_CONFIG } from "@/config/BalanceConfig";
import type { GameStartData } from "@/types/game.types";
import { authService } from "@/services/AuthService";

/**
 * Game Over Scene
 * Jab player mar jata hai tab yeh scene dikhaya jata hai.
 */
export class GameOverScene extends Phaser.Scene {
  private startData?: GameStartData;

  constructor() {
    super({ key: SceneKeys.GAME_OVER });
  }

  init(data?: GameStartData) {
    this.startData = data;
  }

  create() {
    const controller = new CloudSaveController(
      runState.ownerId,
      runState.score,
    );

    const { width, height } = this.cameras.main;
    const cx = width / 2;
    const cy = height / 2;

    // Semi-transparent overlay
    this.add.rectangle(cx, cy, width, height, 0x000000, 0.75);

    // Main death text
    new GameText(this, cx, cy - 140, "YOU DIED", {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 44,
      color: "#ef4444",
    });

    // Stats
    new GameText(this, cx, cy - 70, `Score: ${controller.score}`, {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 20,
      color: "#ffffff",
    });

    const bestText = new GameText(this, cx, cy - 44, "Saving...", {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 20,
      color: "#ffd700",
    });

    new GameText(this, cx, cy - 18, `Gold: ${runState.gold}`, {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 20,
      color: "#ffd700",
    });

    const showBest = (text: string) => {
      if (bestText.textObj.active) {
        bestText.setText(text);
      }
    };

    const attempt = async () => {
      saveAgain.setVisible(false);
      saveAgain.setProps({ disabled: true });

      showBest("Saving...");

      try {
        await controller.save();
      } catch {
        showBest("Save unavailable.");
        return;
      }

      if (!bestText.textObj.active) return;

      showBest(
        controller.best === null
          ? controller.message || "Save unavailable."
          : `Best: ${controller.best}`,
      );

      if (controller.failure === "retry") {
        saveAgain.setVisible(true);
        saveAgain.setProps({ disabled: false });
      }

      retryRun.setProps({
        disabled: controller.failure === "session",
      });
    };

    const doRetry = () => {
      if (
        controller.failure === "session" ||
        authService.authState.status === "checking"
      )
        return;
      runState.reset(PLAYER_CONFIG.maxHp);
      this.scene.stop(SceneKeys.GAME_OVER);
      this.scene.start(SceneKeys.GAME, {
        ...this.startData,
        roomId: undefined,
        runId: undefined,
        role: undefined,
        spawns: undefined,
      });
    };

    // Retry & Main Menu buttons
    const retryRun = new AssetButton(this, cx, cy + 25, {
      label: this.startData?.roomId ? "RETRY SOLO" : "RETRY",
      width: 320,
      height: 64,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    }).on("click", doRetry);

    new AssetButton(this, cx, cy + 105, {
      label: "MAIN MENU",
      width: 320,
      height: 64,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    }).on("click", () => {
      runState.reset(PLAYER_CONFIG.maxHp);
      this.scene.stop(SceneKeys.GAME_OVER);
      this.scene.stop(SceneKeys.UI);
      this.scene.start(SceneKeys.MAIN_MENU);
    });

    const saveAgain = new AssetButton(this, cx, cy + 185, {
      label: "SAVE AGAIN",
      width: 320,
      height: 64,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      disabled: true,
    }).setVisible(false);

    this.input.keyboard?.on("keydown-SPACE", doRetry);

    this.events.once("shutdown", () => {
      this.input.keyboard?.off("keydown-SPACE", doRetry);
    });

    saveAgain.on("click", () => void attempt());

    void attempt();
  }
}
