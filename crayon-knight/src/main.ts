import Phaser from "phaser";
import { GameConfig } from "@/config/GameConfig";
import { BootScene } from "@/scenes/BootScene";
import { PreloadScene } from "@/scenes/PreloadScene";
import { MainMenuScene } from "@/scenes/MainMenuScene";
import { AuthScene } from "@/scenes/AuthScene";
import { GameScene } from "@/scenes/GameScene";
import { UIScene } from "@/scenes/UIScene";
import { GameOverScene } from "@/scenes/GameOverScene";
import { PauseScene } from "@/scenes/PauseScene";
import { OptionsScene } from "@/scenes/OptionsScene";
import { ProfileScene } from "@/scenes/ProfileScene";

// Scene list register karo (order matters for first scene)
const config: Phaser.Types.Core.GameConfig = {
  ...GameConfig,
  scene: [
    BootScene,
    PreloadScene,
    MainMenuScene,
    AuthScene,
    GameScene,
    UIScene,
    GameOverScene,
    PauseScene,
    OptionsScene,
    ProfileScene,
  ],
};

await Promise.all([
  document.fonts.load('16px "Press Start 2P"'),
  document.fonts.load('16px "Rubik"'),
]);

// Game start! 🎮
const game = new Phaser.Game(config);

export default game;
