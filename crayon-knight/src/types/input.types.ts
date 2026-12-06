export type TouchAction =
  "left" | "right" | "up" | "down" | "attack" | "defend" | "jump";
export interface TouchInputPayload {
  action: TouchAction;
  down: boolean;
}
