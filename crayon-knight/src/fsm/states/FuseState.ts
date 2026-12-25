import { BARREL_CONFIG } from "@/config/BalanceConfig";
import type { Enemy } from "@/entities/enemies/Enemy";
import type { IFSMState } from "@/fsm/IFSMState";

export class FuseState implements IFSMState {
  private remainingMs = 0;

  constructor(private readonly enemy: Enemy) {}

  enter(): void {
    this.remainingMs = BARREL_CONFIG.FUSE_MS;
    this.enemy.movement.stop();
    this.enemy.play({ key: `${this.enemy.animPrefix}-attack`, repeat: -1 });
  }

  update(_time: number, delta: number): void {
    if (!this.enemy.isPlayerInRange(BARREL_CONFIG.EXPLODE_RADIUS)) {
      this.enemy.fsm.transition("chase");
      return;
    }
    this.remainingMs -= delta;
    if (this.remainingMs <= 0) this.enemy.detonate();
  }
}
