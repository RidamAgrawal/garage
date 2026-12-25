/**
 * Balance Configuration
 * Constants tuning player, enemy stats and island generation.
 * Game balance ko yahan se easily tweak kiya ja sakta hai.
 */

import Phaser from "phaser";
import { TerrainType } from "@/types/game.types";
import { EnemyType } from "@/types/game.types";
import { AssetKeys } from "@/constants/AssetKeys";
import type { AnyProjectileConfig, AttackMode } from "@/types/combat.types";

export interface EnemyConfig {
  maxHp: number;
  speed: number;
  attackPower: number;
  attackCooldownMs: number;
  attackRange: number;
  knockbackForce: number;
  detectionRange: number;
  goldDrop: { min: number; max: number };
  scoreReward: number;
  attackMode: AttackMode;
  canDefend?: boolean;
  projectile?: AnyProjectileConfig;
  animPrefix?: string;
  scale?: number;
  barTop?: number;
  size: { width: number; height: number };
  offset: { x: number; y: number };
}

export const PLAYER_CONFIG = {
  maxHp: 6, // 3 hearts × 2 HP each
  speed: 160,
  attackPower: 2,
  attackCooldownMs: 400,
  attackRange: 32,
  knockbackForce: 200,
  iframeDurationMs: 800,
};

export const PROJECTILE_CONFIG = {
  POOL_SIZE: 30,
  LIFETIME_MS: 2500,
  DEFAULT_FUSE_MS: 1800,
  BODY_RADIUS: 12,
  EXPLODE_RADIUS: 56,
} as const;

export const BARREL_CONFIG = {
  FUSE_MS: 1200,
  EXPLODE_RADIUS: 64,
} as const;

export const LOOT_CONFIG = {
  MEAT_CHANCE: 0.2,
  MEAT_HEAL: 1,
  SCATTER_PX: 14,
  DESPAWN_MS: 10_000,
  MAX_PICKUPS: 60,
} as const;

const smallEnemy: EnemyConfig = {
  maxHp: 3,
  speed: 90,
  attackPower: 1,
  attackCooldownMs: 1000,
  attackRange: 32,
  detectionRange: 180,
  knockbackForce: 120,
  goldDrop: { min: 2, max: 4 },
  scoreReward: 125,
  attackMode: "melee",
  scale: 0.5,
  size: { width: 64, height: 64 },
  offset: { x: 64, y: 64 },
};

const heavyEnemy: EnemyConfig = {
  ...smallEnemy,
  maxHp: 7,
  speed: 65,
  attackPower: 2,
  attackCooldownMs: 1500,
  attackRange: 44,
  detectionRange: 220,
  knockbackForce: 180,
  goldDrop: { min: 4, max: 7 },
  scoreReward: 250,
  size: { width: 96, height: 88 },
  offset: { x: 80, y: 84 },
};

const rangedEnemy: EnemyConfig = {
  ...smallEnemy,
  attackMode: "ranged",
  attackRange: 200,
  detectionRange: 260,
  attackCooldownMs: 1800,
  speed: 60,
  scoreReward: 150,
};

const goblinConfig: EnemyConfig = {
  maxHp: 3,
  speed: 100,
  attackPower: 1,
  attackCooldownMs: 800,
  attackRange: 24,
  detectionRange: 180,
  knockbackForce: 130,
  goldDrop: { min: 2, max: 5 },
  scoreReward: 200,
  attackMode: "melee",
  animPrefix: "troll",
  scale: 0.35,
  size: { width: 192, height: 192 },
  offset: { x: 96, y: 96 },
};

export const ENEMY_CONFIGS: Record<EnemyType, EnemyConfig> = {
  [EnemyType.BAT]: { ...smallEnemy, maxHp: 2, speed: 130, barTop: 0.14 },
  [EnemyType.BEE]: { ...smallEnemy, maxHp: 2, speed: 110, attackCooldownMs: 1200 },
  [EnemyType.BARREL]: {
    ...smallEnemy,
    speed: 75,
    attackMode: "self-destruct",
    attackRange: 44,
    attackPower: 2,
    attackCooldownMs: 0,
    size: { width: 48, height: 56 },
    offset: { x: 40, y: 36 },
  },
  [EnemyType.GNOLL]: {
    ...rangedEnemy,
    maxHp: 4,
    speed: 90,
    projectile: {
      id: "bone",
      animKey: AssetKeys.GNOLL_BONE,
      behavior: "linear",
      fireDelayMs: 500,
      speed: 220,
      scale: 0.5,
      originOffset: new Phaser.Math.Vector2(0, -10),
      collision: { shape: "circle", radius: 18 },
    },
  },
  [EnemyType.IMP]: { ...smallEnemy, speed: 105, attackCooldownMs: 1300, barTop: 0.14 },
  [EnemyType.LIZARD]: { ...smallEnemy, maxHp: 5, attackRange: 40, barTop: 0.08 },
  [EnemyType.THIEF]: { ...smallEnemy, speed: 135, attackCooldownMs: 800 },
  [EnemyType.TORCH]: { ...smallEnemy, maxHp: 4, attackRange: 40 },
  [EnemyType.BEAR]: { ...heavyEnemy, barTop: 0.27 },
  [EnemyType.PANDA]: { ...heavyEnemy, canDefend: true, barTop: 0.25 },
  [EnemyType.TORCH_GOBLIN]: {
    ...heavyEnemy,
    speed: 105,
    attackCooldownMs: 1300,
    barTop: 0.14,
    size: smallEnemy.size,
    offset: smallEnemy.offset,
  },
  [EnemyType.PIG_RIDER]: { ...heavyEnemy, maxHp: 5, speed: 120, barTop: 0.04 },
  [EnemyType.MINOTAUR]: {
    ...heavyEnemy,
    maxHp: 10,
    attackRange: 56,
    canDefend: true,
    scoreReward: 350,
    size: { width: 112, height: 104 },
    offset: { x: 104, y: 108 },
  },
  [EnemyType.TURTLE]: {
    ...heavyEnemy,
    maxHp: 8,
    speed: 45,
    canDefend: true,
    barTop: 0.30,
    size: { width: 128, height: 88 },
    offset: { x: 96, y: 116 },
  },
  [EnemyType.TNT]: {
    ...rangedEnemy,
    attackCooldownMs: 2300,
    barTop: 0.28,
    projectile: {
      id: "dynamite",
      animKey: AssetKeys.DYNAMITE,
      behavior: "explosive",
      fireDelayMs: 200,
      speed: 260,
      arcHeight: 55,
      fuseMs: 650,
      explodeAnimKey: AssetKeys.EXPLOSION,
      explodeRadius: 48,
      scale: 0.5,
      originOffset: new Phaser.Math.Vector2(0, -10),
      collision: { shape: "circle", radius: 14 },
    },
  },
  [EnemyType.SHAMAN]: {
    ...rangedEnemy,
    maxHp: 4,
    attackRange: 220,
    attackCooldownMs: 2100,
    projectile: {
      id: "shaman-orb",
      animKey: AssetKeys.SHAMAN_PROJECTILE,
      behavior: "linear",
      fireDelayMs: 600,
      speed: 170,
      scale: 0.5,
      originOffset: new Phaser.Math.Vector2(0, -6),
      collision: { shape: "circle", radius: 20 },
    },
  },
  [EnemyType.SLINGER]: {
    ...rangedEnemy,
    speed: 85,
    barTop: 0.3,
    projectile: {
      id: "stone",
      animKey: AssetKeys.SLINGER_STONE,
      behavior: "linear",
      fireDelayMs: 600,
      speed: 245,
      scale: 0.35,
      originOffset: new Phaser.Math.Vector2(0, -4),
      collision: { shape: "circle", radius: 20 },
    },
  },
  [EnemyType.SKELETON]: {
    maxHp: 4,
    speed: 80,
    attackPower: 1,
    attackCooldownMs: 1000,
    attackRange: 48,
    detectionRange: 150,
    knockbackForce: 150,
    goldDrop: { min: 1, max: 3 },
    scoreReward: 100,
    attackMode: "melee",
    canDefend: true,
    animPrefix: "skull", // FSM animation keys: skull-idle, skull-walk, skull-attack
    scale: 0.5, // 192px sprite → ~96px in-game
    size: { width: 64, height: 64 },
    offset: { x: 64, y: 64 },
  },
  [EnemyType.SLIME]: {
    maxHp: 2,
    speed: 50,
    attackPower: 1,
    attackCooldownMs: 1000,
    attackRange: 30,
    detectionRange: 100,
    knockbackForce: 100,
    goldDrop: { min: 0, max: 2 },
    scoreReward: 50,
    attackMode: "melee",
    animPrefix: "spider", // FSM animation keys: spider-idle, spider-run, spider-attack
    scale: 0.5,
    size: { width: 96, height: 80 },
    offset: { x: 48, y: 64 },
  },
  [EnemyType.GOBLIN]: goblinConfig,
  [EnemyType.TROLL]: {
    ...goblinConfig,
    maxHp: 12,
    speed: 65,
    attackPower: 2,
    attackCooldownMs: 1300,
    attackRange: 48,
    goldDrop: { min: 6, max: 10 },
    scoreReward: 400,
    scale: 0.5,
  },
  [EnemyType.BOMBFISH]: {
    ...rangedEnemy,
    speed: 40,
    attackCooldownMs: 2500,
    attackRange: 180,
    detectionRange: 300,
    knockbackForce: 150,
    goldDrop: { min: 2, max: 5 },
    barTop: 0.3,
    projectile: {
      id: "bomb",
      animKey: AssetKeys.BOMB_SPIN,
      speed: 160,
      behavior: "explosive",
      fireDelayMs: 400,
      fuseMs: 1000,
      fuseAnimKey: AssetKeys.BOMB_FUSE,
      explodeAnimKey: AssetKeys.EXPLOSION,
      explodeRadius: 45,
      flightMs: 700,
      arcHeight: 70,
      bounceMs: 350,
      bounceHeight: 25,
      rotation: { enabled: false, speed: 0.006 },
      scale: 0.5,
      originOffset: new Phaser.Math.Vector2(0, -10),
      collision: {
        shape: "circle",
        radius: 16,
      },
    },
  },
  [EnemyType.GNOME]: {
    ...smallEnemy,
    speed: 115,
    attackCooldownMs: 700,
    attackRange: 20,
    detectionRange: 220,
  },
  [EnemyType.LANCER]: {
    maxHp: 5,
    speed: 70,
    attackPower: 2,
    attackCooldownMs: 1400,
    attackRange: 20,
    detectionRange: 260,
    knockbackForce: 180,
    goldDrop: { min: 4, max: 7 },
    scoreReward: 175,
    attackMode: "melee",
    animPrefix: "lancer",
    scale: 0.5,
    size: { width: 64, height: 64 },
    offset: { x: 96, y: 96 },
  },
  [EnemyType.HARPOON_FISH]: {
    ...rangedEnemy,
    detectionRange: 180,
    knockbackForce: 100,
    goldDrop: { min: 3, max: 6 },
    projectile: {
      id: "harpoon",
      animKey: AssetKeys.HARPOON_PROJECTILE,
      fireDelayMs: 300,
      speed: 280,
      behavior: "linear",
      spriteAngle: -Math.PI / 4, // Harpoon.png points up-right.
      lifetimeMs: 1600,
      collision: {
        shape: "rectangle",
        height: 12,
        width: 80,
      },
      scale: 0.5,
      originOffset: new Phaser.Math.Vector2(0, 0),
    },
  },
};

export const ELEVATION_CONFIG = {
  GRAVITY_Z: 950,
  JUMP_VELOCITY: 360,
  CLIFF_HEIGHT: 32,
  CLIFF_CLEAR_RATIO: 0.75,
  AIR_CONTROL: 0.85,
  WATER_DAMAGE: 1,
  HIT_Z: 20, // above this, ground melee/contact cannot connect
} as const;

// total height an airborne entity needs to pass a cliff rect (56: within 8px of the plateau top)
export const CLIFF_CLEAR_TOTAL =
  (TerrainType.ELEVATED - (1 - ELEVATION_CONFIG.CLIFF_CLEAR_RATIO)) *
  ELEVATION_CONFIG.CLIFF_HEIGHT;
