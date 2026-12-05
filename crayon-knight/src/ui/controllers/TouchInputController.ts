import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import { runState } from "@/state/RunState";
import type { TouchPad } from "@/ui/components/TouchPad";
import type { TouchAction, TouchInputPayload } from "@/types/input.types";

export class TouchInputController {
  constructor(private pad: TouchPad) {
    pad.setProps({ canDefend: runState.hasShield });
    pad.on("inputDown", this.onDown);
    pad.on("inputUp", this.onUp);
    EventBus.on(EventKeys.SHIELD_PICKED_UP, this.onShield, this);
  }

  destroy(): void {
    this.pad.off("inputDown", this.onDown);
    this.pad.off("inputUp", this.onUp);
    EventBus.off(EventKeys.SHIELD_PICKED_UP, this.onShield, this);
    for (const action of [
      "left",
      "right",
      "up",
      "down",
      "attack",
      "defend",
      "jump",
    ] as const)
      this.send(action, false);
  }

  private onDown = (action: TouchAction): void => this.send(action, true);
  private onUp = (action: TouchAction): void => this.send(action, false);
  private onShield = (): void => this.pad.setProps({ canDefend: true });
  private send(action: TouchAction, down: boolean): void {
    const payload: TouchInputPayload = { action, down };
    EventBus.emit(EventKeys.TOUCH_INPUT, payload);
  }
}
