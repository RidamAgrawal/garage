/**
 * Pure noise helpers for the infinite world. No Phaser, no DOM, no global state:
 * every function is deterministic for any integer or fractional coordinate, negative or positive.
 */

export type Rng = () => number;

/** Mulberry32: small, fast PRNG with good bit distribution. Returns floats in [0, 1). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hashes both words of each coordinate so the field has no 32-bit wrap seam. */
export function hash2(seed: number, a: number, b: number): number {
  let h = (seed ^ 0x9e3779b9) | 0;
  h ^= Math.imul(Math.floor(a / 2 ** 32), 0x27d4eb2d);
  h ^= Math.imul(Math.floor(b / 2 ** 32), 0x165667b1);
  h = Math.imul(h ^ (a | 0), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ (b | 0), 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic per-chunk seed for props and enemy spawns. */
export function chunkSeed(worldSeed: number, cx: number, cy: number): number {
  return hash2(worldSeed, cx, cy);
}

export interface NoiseShape {
  /** Tiles per lattice cell of the first octave. Halves each octave (minimum 1). */
  wavelength: number;
  octaves: number;
  persistence: number;
  amplitude: number;
}

export interface RidgedShape extends NoiseShape {
  /** Added before the exponent, lifts the whole height field. */
  peaks: number;
  /** Power curve: higher values flatten lowlands and sharpen peaks. */
  exponent: number;
}

const SQRT1_2 = Math.SQRT1_2;
// Eight unit gradients: four axis-aligned, four diagonal.
const GRAD_X = [SQRT1_2, -SQRT1_2, SQRT1_2, -SQRT1_2, 1, -1, 0, 0];
const GRAD_Y = [SQRT1_2, SQRT1_2, -SQRT1_2, -SQRT1_2, 0, 0, 1, -1];

/** Ken Perlin's quintic fade: 6t^5 - 15t^4 + 10t^3. */
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

export class PerlinNoise {
  constructor(private readonly seed: number) {}

  private gradient(xi: number, yi: number): number {
    return hash2(this.seed, xi, yi) >>> 29;
  }

  /** 2D gradient noise in [-1, 1]. */
  noise2(x: number, y: number): number {
    const xf = Math.floor(x);
    const yf = Math.floor(y);
    const fx = x - xf;
    const fy = y - yf;
    const u = fade(fx);
    const v = fade(fy);

    const g00 = this.gradient(xf, yf);
    const g10 = this.gradient(xf + 1, yf);
    const g01 = this.gradient(xf, yf + 1);
    const g11 = this.gradient(xf + 1, yf + 1);

    const n00 = GRAD_X[g00] * fx + GRAD_Y[g00] * fy;
    const n10 = GRAD_X[g10] * (fx - 1) + GRAD_Y[g10] * fy;
    const n01 = GRAD_X[g01] * fx + GRAD_Y[g01] * (fy - 1);
    const n11 = GRAD_X[g11] * (fx - 1) + GRAD_Y[g11] * (fy - 1);

    const nx0 = n00 + u * (n10 - n00);
    const nx1 = n01 + u * (n11 - n01);
    const n = (nx0 + v * (nx1 - nx0)) * Math.SQRT2; // unit gradients peak at sqrt(2)/2
    return n < -1 ? -1 : n > 1 ? 1 : n;
  }

  /**
   * Elevation shaping from the reference main.js: each octave adds amplitude/4 - |noise * amplitude|
   * (ridges where the noise crosses zero), then (sum + 1) / 2 + peaks is raised to `exponent`.
   * The base is clamped at 0 (the reference produced NaN for a negative base with a fractional exponent).
   * Returns [0, 1].
   */
  ridged01(x: number, y: number, shape: RidgedShape): number {
    let sum = 0;
    let wavelength = shape.wavelength;
    let amplitude = shape.amplitude;
    for (let o = 0; o < shape.octaves; o++) {
      const n = this.noise2(x / wavelength, y / wavelength);
      sum += amplitude / 4 - Math.abs(n * amplitude);
      wavelength = Math.max(wavelength / 2, 1);
      amplitude *= shape.persistence;
    }
    const base = Math.max(0, (sum + 1) / 2 + shape.peaks);
    const value = Math.pow(base, shape.exponent);
    return value > 1 ? 1 : value;
  }

  /** Standard normalized FBM in [0, 1], used for the low-frequency biome channel. */
  fbm01(x: number, y: number, shape: NoiseShape): number {
    let sum = 0;
    let norm = 0;
    let wavelength = shape.wavelength;
    let amplitude = shape.amplitude;
    for (let o = 0; o < shape.octaves; o++) {
      sum += this.noise2(x / wavelength, y / wavelength) * amplitude;
      norm += amplitude;
      wavelength = Math.max(wavelength / 2, 1);
      amplitude *= shape.persistence;
    }
    return norm > 0 ? (sum / norm + 1) / 2 : 0.5;
  }
}
