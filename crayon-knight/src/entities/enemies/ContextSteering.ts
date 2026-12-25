import type Phaser from "phaser";
import type { Vector2 } from "@/types/game.types";

type Obstacle = Phaser.Physics.Arcade.Body | Phaser.Physics.Arcade.StaticBody;

export const LOOK_AHEAD = 24;
const headings = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * Math.PI) / 8;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

export function chooseHeading(
  body: Phaser.Physics.Arcade.Body,
  goal: Vector2,
  obstacles: Obstacle[],
): Vector2 {
  const { center, velocity, speed } = body;

  function unsafe({ x, y }: Vector2): boolean {
    for (const other of obstacles) {
      const dx = other.center.x - center.x;
      const dy = other.center.y - center.y;
      const width = body.halfWidth + other.halfWidth;
      if (other.immovable) {
        // Sweep the body along the heading, including corners between the endpoints.
        const height = body.halfHeight + other.halfHeight;
        const mid = LOOK_AHEAD / 2;
        if (
          Math.abs(dx - x * mid) < width + Math.abs(x) * mid - 0.01 &&
          Math.abs(dy - y * mid) < height + Math.abs(y) * mid - 0.01 &&
          Math.abs(dx * y - dy * x) < width * Math.abs(y) + height * Math.abs(x)
        )
          return true;
      } else {
        // Allow escape from a crowd, but reject paths that close the gap further.
        const along = Math.min(LOOK_AHEAD, dx * x + dy * y);
        if (
          along > 0 &&
          (dx - along * x) ** 2 + (dy - along * y) ** 2 < width ** 2
        )
          return true;
      }
    }
    return false;
  }

  // Keep exact pursuit in open space. Mask dangerous slots before ranking interest.
  if (!unsafe(goal)) return goal;
  let best = { x: 0, y: 0 };
  let bestInterest = -Infinity;
  for (const dir of headings) {
    if (unsafe(dir)) continue;
    const pursuit = dir.x * goal.x + dir.y * goal.y;
    const continuity = (dir.x * velocity.x + dir.y * velocity.y) / (speed || 1);
    const interest = pursuit + continuity;
    if (interest > bestInterest) {
      best = dir;
      bestInterest = interest;
    }
  }
  return best;
}
