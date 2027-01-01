import type {
  Controls,
  GuestInput,
  KnightState,
  Role,
  Snapshot,
} from "../../rooms/protocol";
import {
  NEUTRAL_INPUT,
  type PlayerController,
  type PlayerInput,
} from "@/entities/player/PlayerController";
import type { Player } from "@/entities/player/Player";

const STALE_MS = 250;
const INPUT_MS = 50;
export const SNAPSHOT_MS = 1000 / 12;

export class GuestControls {
  private seq = 0;
  private nextId = 0;
  private nextSend = 0;
  private pending: { id: number; time: number }[] = [];
  constructor(
    private runId: string,
    private local: PlayerController,
  ) {}

  press = () => {
    if (this.pending.length < 4)
      this.pending.push({ id: ++this.nextId, time: performance.now() });
  };
  acknowledge(id: number) {
    while (this.pending.length && this.pending[0].id <= id)
      this.pending.shift();
  }
  frame(now: number, reset = false): Controls | undefined {
    if (!reset && now < this.nextSend) return;
    if (reset) this.pending.length = 0;
    while (this.pending.length && now - this.pending[0].time >= STALE_MS)
      this.pending.shift();
    this.nextSend =
      reset || now - this.nextSend >= INPUT_MS
        ? now + INPUT_MS
        : this.nextSend + INPUT_MS;
    const { x, y } = reset ? { x: 0, y: 0 } : this.local.getMovementDirection();
    return {
      type: "player.input",
      runId: this.runId,
      seq: ++this.seq,
      moveX: x,
      moveY: y,
      jumpHeld: !reset && this.local.jumpHeld,
      jumpId: this.pending[0]?.id ?? 0,
    };
  }
}

export class RemoteControls {
  seq = 0;
  jumpId = 0;
  private pending = 0;
  private pressedAt = 0;
  private received = 0;
  private move = { x: 0, y: 0 };

  accept(frame: GuestInput, airborne: boolean, now = performance.now()) {
    if (frame.seq <= this.seq) return;
    this.seq = frame.seq;
    this.received = now;
    this.move = { x: frame.moveX, y: frame.moveY };
    if (!frame.jumpId || airborne) {
      this.jumpId = Math.max(this.jumpId, this.pending, frame.jumpId);
      this.pending = 0;
    } else if (frame.jumpId > Math.max(this.jumpId, this.pending)) {
      this.pending = frame.jumpId;
      this.pressedAt = now;
    }
  }
  readonly input: PlayerInput = {
    ...NEUTRAL_INPUT,
    getMovementDirection: () =>
      performance.now() - this.received < STALE_MS ? this.move : { x: 0, y: 0 },
    isJumpJustPressed: () => {
      if (!this.pending) return false;
      this.jumpId = this.pending;
      this.pending = 0;
      return performance.now() - this.pressedAt < STALE_MS;
    },
  };
}

export function describeKnight(
  role: Role,
  p: Player,
  remote?: RemoteControls,
): KnightState {
  const { velocity } = p.body!;
  const { z, vz, groundLevel, isGrounded } = p.elevation!;
  return {
    role,
    x: p.x,
    y: p.y,
    vx: velocity.x,
    vy: velocity.y,
    z,
    vz,
    groundLevel,
    facing: p.movement.getFacing(),
    flipX: p.flipX,
    action: !isGrounded
      ? "jump"
      : p.fsm.getCurrentStateKey() === "run"
        ? "run"
        : "idle",
    hp: p.health.getCurrentHp(),
    respawn: p.respawns,
    seq: remote?.seq ?? 0,
    jumpId: remote?.jumpId ?? 0,
  };
}

// Stay one packet behind so the two samples usually bracket the render time.
export class SnapshotBuffer {
  private samples: { at: number; frame: Snapshot }[] = [];
  push(frame: Snapshot, at = performance.now()) {
    if (frame.tick <= (this.samples.at(-1)?.frame.tick ?? 0)) return;
    this.samples.push({ at, frame });
    if (this.samples.length > 6) this.samples.shift();
  }
  render(now: number, draw: (knight: KnightState) => void) {
    const t = now - SNAPSHOT_MS;
    while (this.samples.length > 1 && this.samples[1].at <= t)
      this.samples.shift();
    const [a, b] = this.samples;
    if (!a) return;
    const f = b
      ? Math.min(1, Math.max(0, (t - a.at) / Math.max(1, b.at - a.at)))
      : 0;
    a.frame.knights.forEach((p, i) => {
      const q = b?.frame.knights[i];
      if (!q) return draw(p);
      if (q.respawn !== p.respawn || b.at - a.at > STALE_MS) return draw(q);
      draw({
        ...p,
        x: p.x + (q.x - p.x) * f,
        y: p.y + (q.y - p.y) * f,
        z: p.z + (q.z - p.z) * f,
      });
    });
  }
}
