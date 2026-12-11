/**
 * Entities y-sort at depth = body.bottom (Entity.preUpdate). In an infinite world that value can be
 * hugely positive or negative, so terrain and overlays cannot use small fixed numbers:
 * terrain would draw over entities north of y = 0, and "depth 5000" overlays would sort under
 * entities further south than 5000 px.
 */
export const DEPTH = {
  /** Terrain layers use TERRAIN + a small offset (0 to 10). */
  TERRAIN: -1_000_000_000,
  /** Health bars, floating text, anything that must always be above the y-sorted world. */
  OVERLAY: 1_000_000_000,
} as const;
