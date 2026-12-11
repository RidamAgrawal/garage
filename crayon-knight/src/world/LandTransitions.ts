import type Phaser from "phaser";
import { FLAT_AUTOTILE } from "@/dungeon/Autotile";
import { TerrainType } from "@/types/game.types";
import {
  BIOME_TILESET_KEYS,
  LAND_TRANSITIONS_KEY,
  WORLD_CONFIG,
} from "@/world/WorldConfig";

const N = 1,
  NE = 2,
  E = 4,
  SE = 8,
  S = 16,
  SW = 32,
  W = 64,
  NW = 128;
const neighbors = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
] as const;

/** Both grids include the chunk's one-tile halo. Only the higher-priority material crosses a join. */
export function collectLandMasks(
  terrain: Uint8Array,
  biomes: Uint8Array,
  i: number,
  stride: number,
  masks: Uint8Array,
): void {
  masks.fill(0);
  if (terrain[i] !== TerrainType.FLAT || biomes[i] === masks.length - 1) return;
  for (let d = 0; d < neighbors.length; d++) {
    const [dx, dy] = neighbors[d];
    const j = i + dy * stride + dx;
    const owner = biomes[j];
    if (terrain[j] !== TerrainType.FLAT || owner <= biomes[i]) continue;
    // A diagonal cannot carry a corner across a cliff or a channel.
    if (dx && dy && (terrain[i + dx] !== TerrainType.FLAT || terrain[i + dy * stride] !== TerrainType.FLAT)) continue;
    masks[owner] |= 1 << d;
  }
}

// A diagonal only adds pixels when neither adjoining edge already covers that corner.
const shapes: number[] = [];
const frames = Uint8Array.from({ length: 256 }, (_, bits) => {
  if (bits & (N | E)) bits &= ~NE;
  if (bits & (E | S)) bits &= ~SE;
  if (bits & (S | W)) bits &= ~SW;
  if (bits & (W | N)) bits &= ~NW;
  if (!shapes.includes(bits)) shapes.push(bits);
  return shapes.indexOf(bits);
});
const columns = 16;
const rows = Math.ceil(shapes.length / columns);

export function landTransitionFrame(biome: number, mask: number): number {
  // Biome zero never paints over another material, so it needs no atlas frames.
  return (biome - 1) * rows * columns + frames[mask];
}

function makeMaskBank(size: number): HTMLCanvasElement {
  const bank = document.createElement("canvas");
  bank.width = columns * size;
  bank.height = rows * size;
  const maskContext = bank.getContext("2d")!;
  const pixels = maskContext.createImageData(bank.width, bank.height);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sample in two-pixel steps. The periodic contour meets itself at tile boundaries.
      const u = ((Math.floor(x / 2) * 2 + 1) * Math.PI * 2) / size;
      const v = ((Math.floor(y / 2) * 2 + 1) * Math.PI * 2) / size;
      const r =
        8 +
        3 * Math.sin(2 * u + v) +
        2 * Math.cos(u - 3 * v) +
        Math.sin(5 * u + 4 * v);
      const dx = Math.min(x + 0.5, size - x - 0.5);
      const dy = Math.min(y + 0.5, size - y - 0.5);
      const west = x < size / 2;
      const north = y < size / 2;
      const horizontal = west ? W : E;
      const vertical = north ? N : S;
      const corner = north ? (west ? NW : NE) : west ? SW : SE;
      const edges = (dx <= r ? horizontal : 0) | (dy <= r ? vertical : 0);
      const tip = dx * dx + dy * dy <= r * r ? corner : 0;
      const elbow =
        dx < 2 * r && dy < 2 * r && Math.hypot(2 * r - dx, 2 * r - dy) >= r;
      const bothEdges = horizontal | vertical;
      for (let f = 0; f < shapes.length; f++) {
        const mask = shapes[f];
        if ((mask & (edges | tip)) || (elbow && (mask & bothEdges) === bothEdges)) {
          const px = (f % columns) * size + x;
          const py = Math.floor(f / columns) * size + y;
          pixels.data[(py * bank.width + px) * 4 + 3] = 255;
        }
      }
    }
  }
  maskContext.putImageData(pixels, 0, 0);
  return bank;
}

/** Bake the shared silhouettes once so streamed chunks only place normal atlas tiles. */
export function bakeLandTransitions(textures: Phaser.Textures.TextureManager): void {
  if (textures.exists(LAND_TRANSITIONS_KEY)) return;
  const size = WORLD_CONFIG.TILE_SIZE;
  const bank = makeMaskBank(size);
  const atlas = document.createElement("canvas");
  atlas.width = bank.width;
  atlas.height = bank.height * (BIOME_TILESET_KEYS.length - 1);
  const ctx = atlas.getContext("2d")!;
  for (let biome = 1; biome < BIOME_TILESET_KEYS.length; biome++) {
    const key = BIOME_TILESET_KEYS[biome];
    const sheet = textures.get(key).getSourceImage();
    if (!(sheet instanceof HTMLImageElement))
      throw new Error(`[World] Missing biome image "${key}"`);
    const sheetCols = sheet.width / size;
    const sx = (FLAT_AUTOTILE.c % sheetCols) * size;
    const sy = Math.floor(FLAT_AUTOTILE.c / sheetCols) * size;
    for (let f = 1; f < shapes.length; f++) {
      ctx.drawImage(
        sheet,
        sx,
        sy,
        size,
        size,
        (f % columns) * size,
        (biome - 1) * bank.height + Math.floor(f / columns) * size,
        size,
        size,
      );
    }
  }
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = ctx.createPattern(bank, "repeat")!;
  ctx.fillRect(0, 0, atlas.width, atlas.height);
  // A plain texture avoids CanvasTexture's extra CPU pixel buffer for this immutable atlas.
  const texture = textures.create(LAND_TRANSITIONS_KEY, atlas);
  if (!texture) throw new Error("[World] Could not register land transitions");
  texture.add("__BASE", 0, 0, 0, atlas.width, atlas.height);
}
