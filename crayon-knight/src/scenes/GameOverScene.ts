import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { GameText } from "@/ui/GameText";
import { runState } from "@/state/RunState";
import { storageService } from "@/services/StorageService";
import { PLAYER_CONFIG } from "@/config/BalanceConfig";
import type { GameStartData } from "@/types/game.types";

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
    storageService.updateHighScore(runState.score);
    const saved = storageService.load();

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
    new GameText(this, cx, cy - 70, `Score: ${runState.score}`, {
      textType: "bitmap",
      fontKey: "medievalSharp",
      fontSize: 20,
      color: "#ffffff",
    });

    new GameText(this, cx, cy - 44, `Best: ${saved.highScore}`, {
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

    const doRetry = () => {
      runState.reset(PLAYER_CONFIG.maxHp);
      this.scene.stop(SceneKeys.GAME_OVER);
      this.scene.start(SceneKeys.GAME, this.startData);
    };

    // Retry & Main Menu buttons
    new AssetButton(this, cx, cy + 25, {
      label: "RETRY",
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

    // Spacebar keyboard shortcut for quick restart
    this.input.keyboard?.once("keydown-SPACE", doRetry);
  }
}
