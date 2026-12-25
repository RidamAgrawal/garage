import { IFSMState } from "@/fsm/IFSMState";

/**
 * PatrolState — Enemy wanders, then returns to idle.
 * Transitions: player in range → chase, patrol timer done → idle.
 */
export class PatrolState implements IFSMState {
  private entity: any;
  private endTime = 0;

  constructor(entity: any) {
    this.entity = entity;
  }

  enter(): void {
    this.entity.play(`${this.entity.animPrefix}-run`, true);

    // Patrol for 2–3 seconds
    this.endTime = this.entity.scene.time.now + 2000 + Math.random() * 1000;
  }

  update(time: number): void {
    // Chase takes priority
    if (
      this.entity.isPlayerInRange &&
      this.entity.isPlayerInRange(this.entity.detectionRange ?? 200)
    ) {
      this.entity.fsm.transition("chase");
      return;
    }

    if (time >= this.endTime) {
      this.entity.fsm.transition("idle");
      return;
    }

    this.entity.patrol(time);
  }

  exit(): void {
    this.entity.body?.setVelocity(0, 0);
  }
}
