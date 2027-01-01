import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import { SceneKeys } from "@/constants/SceneKeys";
import { runState } from "@/state/RunState";
import type Phaser from "phaser";

export class PauseController {
  constructor(private scene: Phaser.Scene) {}

  resume(): void {
    this.scene.scene.stop(SceneKeys.PAUSE);
    if (this.scene.scene.isPaused(SceneKeys.GAME))
      this.scene.scene.resume(SceneKeys.GAME);
    else EventBus.emit(EventKeys.LOCAL_PAUSE_CHANGED, false);
  }

  options(): void {
    if (this.scene.scene.isActive(SceneKeys.OPTIONS)) return;
    this.scene.scene.launch(SceneKeys.OPTIONS, { callerKey: SceneKeys.PAUSE });
  }

  mainMenu(): void {
    runState.reset();
    this.scene.scene.stop(SceneKeys.PAUSE);
    this.scene.scene.stop(SceneKeys.OPTIONS);
    this.scene.scene.stop(SceneKeys.UI);
    this.scene.scene.stop(SceneKeys.GAME);
    this.scene.scene.start(SceneKeys.MAIN_MENU);
  }
}
