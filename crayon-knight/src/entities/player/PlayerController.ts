import Phaser from "phaser";
import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import type { TouchInputPayload } from "@/types/input.types";

/**
 * PlayerController handles input for the player.
 * Hindi: Encapsulation ka use karte hue input logic ko ek alag class mein rakha gaya hai.
 */
export class PlayerController {
  private scene: Phaser.Scene;
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd: any;
  private attackKey: Phaser.Input.Keyboard.Key;
  private defenseKey: Phaser.Input.Keyboard.Key;
  private defenseKeyL: Phaser.Input.Keyboard.Key;
  private jumpKey: Phaser.Input.Keyboard.Key;
  private specialKey: Phaser.Input.Keyboard.Key;
  private virtualHeld = new Set<string>();
  private virtualPressed = new Set<string>();

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    if (!this.scene.input.keyboard) {
      throw new Error("Keyboard input is not enabled");
    }

    this.cursors = this.scene.input.keyboard.createCursorKeys();

    this.wasd = this.scene.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
    });

    this.attackKey = this.scene.input.keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.SPACE,
    );
    this.defenseKey = this.scene.input.keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.SHIFT,
    );
    this.defenseKeyL = this.scene.input.keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.L,
    );
    this.jumpKey = this.scene.input.keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.C,
    );
    this.specialKey = this.scene.input.keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.X,
    );
    EventBus.on(EventKeys.TOUCH_INPUT, this.onTouchInput);
  }

  /**
   * Get the movement direction based on held keys.
   */
  getMovementDirection(): { x: number; y: number } {
    let dirX = 0;
    let dirY = 0;

    if (
      this.cursors.left.isDown ||
      this.wasd.left.isDown ||
      this.virtualHeld.has("left")
    ) {
      dirX = -1;
    } else if (
      this.cursors.right.isDown ||
      this.wasd.right.isDown ||
      this.virtualHeld.has("right")
    ) {
      dirX = 1;
    }

    if (
      this.cursors.up.isDown ||
      this.wasd.up.isDown ||
      this.virtualHeld.has("up")
    ) {
      dirY = -1;
    } else if (
      this.cursors.down.isDown ||
      this.wasd.down.isDown ||
      this.virtualHeld.has("down")
    ) {
      dirY = 1;
    }

    const scale = dirX && dirY ? Math.SQRT1_2 : 1;
    return { x: dirX * scale, y: dirY * scale };
  }

  /**
   * Check if attack was just pressed.
   */
  isAttackPressed(): boolean {
    return (
      Phaser.Input.Keyboard.JustDown(this.attackKey) ||
      Phaser.Input.Keyboard.JustDown(this.specialKey) ||
      this.consumeVirtual("attack", "special")
    );
  }

  /**
   * Check if special attack was just pressed.
   */
  isSpecialPressed(): boolean {
    return (
      Phaser.Input.Keyboard.JustDown(this.specialKey) ||
      this.consumeVirtual("special")
    );
  }

  /**
   * Check if jump was just pressed.
   */
  isJumpJustPressed(): boolean {
    return (
      Phaser.Input.Keyboard.JustDown(this.jumpKey) ||
      this.consumeVirtual("jump")
    );
  }

  /**
   * Check if defense was just pressed
   */
  isDefensePressed(): boolean {
    return (
      Phaser.Input.Keyboard.JustDown(this.defenseKey) ||
      Phaser.Input.Keyboard.JustDown(this.defenseKeyL) ||
      this.consumeVirtual("defend")
    );
  }

  /**
   * Check if defense is currently held down
   */
  isDefenseDown(): boolean {
    return (
      this.defenseKey.isDown ||
      this.defenseKeyL.isDown ||
      this.virtualHeld.has("defend")
    );
  }

  private onTouchInput = (input: TouchInputPayload): void => {
    if (input.down) {
      if (!this.virtualHeld.has(input.action))
        this.virtualPressed.add(input.action);
      this.virtualHeld.add(input.action);
    } else {
      this.virtualHeld.delete(input.action);
    }
  };

  private consumeVirtual(...actions: string[]): boolean {
    for (const action of actions) {
      if (this.virtualPressed.delete(action)) return true;
    }
    return false;
  }

  /**
   * Cleanup resources.
   */
  destroy(): void {
    EventBus.off(EventKeys.TOUCH_INPUT, this.onTouchInput);
    this.virtualHeld.clear();
    this.virtualPressed.clear();
    this.scene.input.keyboard?.removeKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.scene.input.keyboard?.removeKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);
    this.scene.input.keyboard?.removeKey(Phaser.Input.Keyboard.KeyCodes.L);
    this.scene.input.keyboard?.removeKey(Phaser.Input.Keyboard.KeyCodes.C);
    this.scene.input.keyboard?.removeKey(Phaser.Input.Keyboard.KeyCodes.X);
  }
}
