import { IFSMState } from "@/fsm/IFSMState";

export class AttackState implements IFSMState {
  private entity: any;
  private fallbackTimer: Phaser.Time.TimerEvent | null = null;

  private finish = (): void => {
    if (this.entity.isEnemy) {
      this.entity.fsm.transition("chase");
      return;
    }
    const airborne = this.entity.elevation && !this.entity.elevation.isGrounded;
    this.entity.fsm.transition(airborne ? "jump" : "idle");
  };

  constructor(entity: any) {
    this.entity = entity;
  }

  enter(): void {
    if (this.entity.body) {
      this.entity.body.setVelocity(0, 0);
    }

    // Current state decides which animation to play
    const currentState = this.entity.fsm.getCurrentStateKey();
    const attackNumber = currentState === "attack2" ? "attack2" : "attack";

    const attackKey = `${this.entity.animPrefix}-${attackNumber}`;
    const anims = this.entity.scene.anims;

    if (anims.exists(attackKey)) {
      this.entity.play(attackKey, true);

      this.entity.once("animationcomplete", this.finish);
    } else {
      this.entity.play(`${this.entity.animPrefix}-idle`, true);

      this.fallbackTimer = this.entity.scene.time.delayedCall(400, () => {
        if (this.entity.active) this.finish();
      });
    }

    if (this.entity.executeAttack) {
      this.entity.executeAttack();
    }
  }

  update(): void {}

  exit(): void {
    this.entity.off("animationcomplete", this.finish);
    this.fallbackTimer?.remove();
    this.fallbackTimer = null;
  }
}
