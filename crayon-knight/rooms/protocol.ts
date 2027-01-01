// Shared by the Worker and browser. The reservation grants host or guest access.
// Each authenticated participant keeps one specific role until leaving.
export const PROTOCOL_VERSION = 6;
export const ROLES = ["host", "guest", "guest2", "guest3", "guest4"] as const;
export type Role = (typeof ROLES)[number];

export type Controls = {
  type: "player.input";
  runId: string;
  seq: number;
  moveX: number;
  moveY: number;
  jumpHeld: boolean;
  jumpId: number;
};
export type GuestInput = Controls & { role: Role };
export type KnightState = {
  role: Role;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  groundLevel: number;
  facing: number;
  flipX: boolean;
  action: "idle" | "run" | "jump";
  hp: number;
  respawn: number;
  seq: number;
  jumpId: number;
};
export type Snapshot = {
  type: "world.snapshot";
  runId: string;
  tick: number;
  knights: KnightState[];
};

const counter = (n: number) => Number.isSafeInteger(n) && n >= 0;
const bounded = (n: number, limit: number) =>
  Number.isFinite(n) && Math.abs(n) <= limit;
const axis = (n: number) => n === 0 || n === 1 || n === -1;

export function validInput(frame: Controls, runId: string, relayed = false) {
  return (
    frame.type === "player.input" &&
    frame.runId === runId &&
    Object.keys(frame).length === (relayed ? 8 : 7) &&
    counter(frame.seq) &&
    frame.seq > 0 &&
    axis(frame.moveX) &&
    axis(frame.moveY) &&
    typeof frame.jumpHeld === "boolean" &&
    counter(frame.jumpId)
  );
}

export function validSnapshot(
  frame: Snapshot,
  runId: string,
  roles: readonly Role[],
) {
  return (
    frame.type === "world.snapshot" &&
    frame.runId === runId &&
    Object.keys(frame).length === 4 &&
    counter(frame.tick) &&
    frame.tick > 0 &&
    Array.isArray(frame.knights) &&
    frame.knights.length === roles.length &&
    frame.knights.every(
      (k, i) =>
        k?.role === roles[i] &&
        Object.keys(k).length === 15 &&
        bounded(k.x, 1e7) &&
        bounded(k.y, 1e7) &&
        bounded(k.vx, 1000) &&
        bounded(k.vy, 1000) &&
        bounded(k.z, 512) &&
        bounded(k.vz, 2000) &&
        counter(k.groundLevel) &&
        k.groundLevel <= 2 &&
        counter(k.facing) &&
        k.facing <= 3 &&
        typeof k.flipX === "boolean" &&
        (k.action === "idle" || k.action === "run" || k.action === "jump") &&
        counter(k.hp) &&
        k.hp <= 10000 &&
        counter(k.respawn) &&
        counter(k.seq) &&
        counter(k.jumpId),
    )
  );
}
