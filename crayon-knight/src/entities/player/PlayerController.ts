import Phaser from "phaser";
import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import type { TouchInputPayload } from "@/types/input.types";

export type PlayerInput = Pick<
  PlayerController,
  | "getMovementDirection"
  | "isJumpJustPressed"
  | "isAttackPressed"
  | "isDefensePressed"
  | "isDefenseDown"
>;

export const NEUTRAL_INPUT: PlayerInput = {
  getMovementDirection: () => ({ x: 0, y: 0 }),
  isAttackPressed: () => false,
  isDefenseDown: () => false,
  isDefensePressed: () => false,
  isJumpJustPressed: () => false,
};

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
  private chatFocused = false;
  private suspended = false;
  onJumpPress?: () => void;
  private jumpAt = -Infinity;
  private captureJump = () => {
    if (this.blocked) return;
    this.jumpAt = performance.now();
    this.onJumpPress?.();
  };
  private get blocked() {
    return this.chatFocused || this.suspended;
  }
  get jumpHeld() {
    return (
      !this.blocked && (this.jumpKey.isDown || this.virtualHeld.has("jump"))
    );
  }
  setSuspended(value: boolean) {
    this.suspended = value;
    this.resetInputs();
  }

  readonly explorationInput: PlayerInput = {
    ...NEUTRAL_INPUT,
    getMovementDirection: () => this.getMovementDirection(),
    isJumpJustPressed: () => this.isJumpJustPressed(),
  };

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
    this.jumpKey.on("down", this.captureJump);
    EventBus.on(EventKeys.TOUCH_INPUT, this.onTouchInput);
  }

  /**
   * Get the movement direction based on held keys.
   */
  getMovementDirection(): { x: number; y: number } {
    if (this.blocked) return { x: 0, y: 0 };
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

    return { x: dirX, y: dirY };
  }

  /**
   * Check if attack was just pressed.
   */
  isAttackPressed(): boolean {
    if (this.blocked) return false;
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
    if (this.blocked) return false;
    return (
      Phaser.Input.Keyboard.JustDown(this.specialKey) ||
      this.consumeVirtual("special")
    );
  }

  /**
   * Check if jump was just pressed.
   */
  isJumpJustPressed(): boolean {
    if (this.blocked) return false;
    const pressed = performance.now() - this.jumpAt < 120;
    this.jumpAt = -Infinity;
    return pressed;
  }

  /**
   * Check if defense was just pressed
   */
  isDefensePressed(): boolean {
    if (this.blocked) return false;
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
    if (this.blocked) return false;
    return (
      this.defenseKey.isDown ||
      this.defenseKeyL.isDown ||
      this.virtualHeld.has("defend")
    );
  }

  private onTouchInput = (input: TouchInputPayload): void => {
    if (this.blocked) return;
    if (input.down) {
      if (!this.virtualHeld.has(input.action)) {
        if (input.action === "jump") this.captureJump();
        else this.virtualPressed.add(input.action);
      }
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

  get isChatFocused(): boolean {
    return this.chatFocused;
  }

  public setChatFocused(focused: boolean): void {
    this.chatFocused = focused;
    this.resetInputs();
  }

  public resetInputs(): void {
    this.jumpAt = -Infinity;
    this.virtualHeld.clear();
    this.virtualPressed.clear();
    this.scene.input.keyboard?.resetKeys();
  }

  /**
   * Cleanup resources.
   */
  destroy(): void {
    this.jumpKey.off("down", this.captureJump);
    this.onJumpPress = undefined;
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
