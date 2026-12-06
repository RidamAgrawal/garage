import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import { runState } from "@/state/RunState";
import type { ProgressBar } from "@/ui/primitives/ProgressBar";
import type { Button } from "@/ui/primitives/Button";
import type { GoldDisplay } from "@/ui/components/GoldDisplay";
import type { GameTextObject } from "@/types/ui.types";

export class HudController {
  constructor(
    private health: ProgressBar,
    private gold: GoldDisplay,
    private score: GameTextObject,
    private pause: Button,
  ) {
    EventBus.on(EventKeys.PLAYER_HEALTH_CHANGED, this.onHealth, this);
    EventBus.on(EventKeys.GOLD_CHANGED, this.onGold, this);
    EventBus.on(EventKeys.SCORE_CHANGED, this.onScore, this);
    this.onHealth(runState.hp, runState.maxHp);
    this.onGold(runState.gold);
    this.onScore(runState.score);
    pause.on("click", this.onPause);
  }

  destroy(): void {
    EventBus.off(EventKeys.PLAYER_HEALTH_CHANGED, this.onHealth, this);
    EventBus.off(EventKeys.GOLD_CHANGED, this.onGold, this);
    EventBus.off(EventKeys.SCORE_CHANGED, this.onScore, this);
    this.pause.off("click", this.onPause);
  }

  private onHealth = (value: number, max: number): void => {
    this.health.setProps({ value, max });
  };
  private onGold = (amount: number): void => {
    this.gold.setProps({ amount });
  };
  private onScore = (amount: number): void => {
    this.score.setText(`SCORE ${amount}`);
  };
  private onPause = (): void => {
    EventBus.emit(EventKeys.PAUSE_REQUESTED);
  };
}
