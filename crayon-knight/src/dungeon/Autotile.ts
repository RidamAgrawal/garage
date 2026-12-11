export interface AutotileIndices {
  tl: number;
  t: number;
  tr: number;
  l: number;
  c: number;
  r: number;
  bl: number;
  b: number;
  br: number;
  topCap: number;
  verticalMiddleCap: number;
  bottomCap: number;
  leftCap: number;
  horizontalMiddleCap: number;
  rightCap: number;
  roundCap: number;
}

export const FLAT_AUTOTILE: AutotileIndices = {
  tl: 0,
  t: 1,
  tr: 2,
  l: 9,
  c: 10,
  r: 11,
  bl: 18,
  b: 19,
  br: 20,
  topCap: 3,
  verticalMiddleCap: 12,
  bottomCap: 21,
  leftCap: 27,
  horizontalMiddleCap: 28,
  rightCap: 29,
  roundCap: 35,
};

export const ELEVATED_AUTOTILE: AutotileIndices = {
  tl: 5,
  t: 6,
  tr: 7,
  l: 14,
  c: 15,
  r: 16,
  bl: 23,
  b: 24,
  br: 25,
  topCap: 8,
  verticalMiddleCap: 17,
  bottomCap: 26,
  leftCap: 32,
  horizontalMiddleCap: 33,
  rightCap: 34,
  roundCap: 35,
};

/** Shadow sheet tiles: under a cliff face, and on the row below it. */
export const SHADOW_TILE = { CLIFF: 4, BELOW_CLIFF: 7 } as const;

/** Water Foam1 base indices. Each animates as base + frame * frameStep. */
export const FOAM_TILE = {
  BOTTOM: 97,
  BOTTOM_RIGHT: 98,
  RIGHT: 50,
  TOP_RIGHT: 2,
  TOP: 1,
  TOP_LEFT: 0,
  LEFT: 48,
  BOTTOM_LEFT: 96,
  /** Drawn on land tiles along the coast, under the land. */
  LAND_EDGE: 49,
} as const;

export const FOAM_ANIMATION = { frameStep: 3, frameCount: 16 } as const;

/** Water_Rocks_01: 16 frames, one tile each. */
export const ROCK_ANIMATION = { baseIndex: 0, frameStep: 1, frameCount: 16 } as const;

/** Standard 3x3 autotile lookup. `check(x, y)` answers "is this neighbor part of the same surface?". */
export function get3x3Index(
  x: number,
  y: number,
  check: (x: number, y: number) => boolean,
  idx: AutotileIndices,
): number {
  const hasT = check(x, y - 1);
  const hasB = check(x, y + 1);
  const hasL = check(x - 1, y);
  const hasR = check(x + 1, y);

  if (!hasT && !hasL && !hasR && !hasB) return idx.roundCap;
  if (!hasT && !hasL && !hasR && hasB) return idx.topCap;
  if (hasT && !hasL && !hasR && !hasB) return idx.bottomCap;
  if (!hasT && !hasL && hasR && !hasB) return idx.leftCap;
  if (!hasT && hasL && !hasR && !hasB) return idx.rightCap;

  // 1-tile wide middle corridors (opposite sides bordered)
  if (!hasL && !hasR) return idx.verticalMiddleCap;
  if (!hasT && !hasB) return idx.horizontalMiddleCap;

  if (!hasT && !hasL) return idx.tl;
  if (!hasT && !hasR) return idx.tr;
  if (!hasT) return idx.t;
  if (!hasB && !hasL) return idx.bl;
  if (!hasB && !hasR) return idx.br;
  if (!hasB) return idx.b;
  if (!hasL) return idx.l;
  if (!hasR) return idx.r;
  return idx.c;
}

/** Cliff-face tile for a tile that sits directly below a plateau tile. */
export function cliffTileIndex(
  isElevated: (x: number, y: number) => boolean,
  x: number,
  y: number,
): number {
  const left = !isElevated(x - 1, y - 1);
  const right = !isElevated(x + 1, y - 1);
  if (left && right) return 44;
  if (left) return 41;
  if (right) return 43;
  return 42;
}
