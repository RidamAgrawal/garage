import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { EventKeys } from "@/constants/EventKeys";
import { EventBus } from "@/events/EventBus";
import { TilemapManager, IslandGenerator } from "@/dungeon";
import { SpawnManager } from "@/systems/SpawnManager";
import { Player } from "@/entities/player/Player";
import { AssetKeys, WARRIOR_PREFIX } from "@/constants/AssetKeys";
import { runState } from "@/state/RunState";
import { AudioSystem } from "@/systems/AudioSystem";
import {
  BoundaryType,
  type GameStartData,
  TerrainType,
} from "@/types/game.types";
import { ELEVATION_CONFIG, PLAYER_CONFIG } from "@/config/BalanceConfig";
import { ProjectileSystem, type Projectile } from "@/systems/ProjectileSystem";
import { LootSystem } from "@/systems/LootSystem";
import { Enemy } from "@/entities/enemies/Enemy";
import { WorldManager } from "@/world/WorldManager";
import { WORLD_CONFIG } from "@/world/WorldConfig";
import type {
  EnemyDiedPayload,
  ProjectileExplodedPayload,
} from "@/types/combat.types";
import { authService } from "@/services/AuthService";
import {
  multiplayerController,
  type MultiplayerState,
} from "@/ui/controllers/MultiplayerController";
import { PauseController } from "@/ui/controllers/PauseController";
import {
  PlayerController,
  type PlayerInput,
} from "@/entities/player/PlayerController";
import type { SpawnGroup } from "@/world/TerrainSampler";
import type {
  Role,
  GuestInput,
  Snapshot,
  KnightState,
} from "../../rooms/protocol";
import {
  GuestControls,
  RemoteControls,
  SnapshotBuffer,
  SNAPSHOT_MS,
  describeKnight,
} from "@/systems/RoomMovement";
import type { TerrainQuery } from "@/components/ElevationComponent";

/**
 * GameScene — THE HEART OF THE GAME 💖
 *
 * Single Responsibility: GameScene sirf orchestration karta hai.
 * Actual logic Entity classes, Components, aur Systems mein hai.
 */
export class GameScene extends Phaser.Scene {
  private playerController!: PlayerController;
  private player?: Player;
  private guests = new Map<
    Role,
    { player: Player; controls: RemoteControls }
  >();
  private replicas = new Map<
    Role,
    { sprite: Phaser.GameObjects.Sprite; shadow: Phaser.GameObjects.Ellipse }
  >();
  private sender?: GuestControls;
  private snapshots?: SnapshotBuffer;
  private tick = 0;
  private nextSnapshot = 0;
  private menuOpen = false;
  private blurred = false;
  private boundaries!: Phaser.Physics.Arcade.StaticGroup;
  private startData: GameStartData = {};
  private audioSystem = new AudioSystem();
  private world?: WorldManager;
  private projectileSystem?: ProjectileSystem;
  private lootSystem?: LootSystem;
  private escapeKey?: Phaser.Input.Keyboard.Key;
  private waitingForWorld = false;

  constructor() {
    super({ key: SceneKeys.GAME });
  }

  init(data?: GameStartData) {
    this.startData = { mapType: "infinite", ...data };
    this.waitingForWorld = !!this.startData.roomId;
    this.menuOpen = false;
    this.blurred = false;
    this.tick = 0;
    this.nextSnapshot = 0;

    runState.ownerId =
      data?.roomId || import.meta.env.MODE === "lan"
        ? null
        : (authService.currentUser?.id ?? null);
  }

  create() {
    const { mapType, seed, spawns, role, roomId } = this.startData;
    if (
      roomId &&
      (!role || !spawns || !this.startData.runId || mapType !== "infinite")
    ) {
      multiplayerController.leave();
      new PauseController(this).mainMenu();
      return;
    }
    this.audioSystem.init(this);

    // ============================================================
    // Step 1: Map Setup
    // ============================================================
    let map: Phaser.Tilemaps.Tilemap | undefined;
    let terrainAt = (_x: number, _y: number): TerrainType => TerrainType.FLAT;
    let shieldAt: { x: number; y: number } | undefined;
    let spawnPoints: {
      player: { x: number; y: number } | null;
      enemies: { x: number; y: number; type: string }[];
    };

    if (mapType === "tiled") {
      const tiled = new TilemapManager();
      map = tiled.createTilemap(this);
      this.boundaries = tiled.createCliffColliders(this);
      spawnPoints = tiled.getSpawnPoints();
    } else if (mapType === "procedural") {
      const island = new IslandGenerator().generate(this, seed);
      ({ map, terrainAt, spawnPoints } = island);
      this.boundaries = island.boundaries;
    } else {
      this.world = new WorldManager();
      const start = this.world.init(this, seed, spawns, role);
      this.boundaries = this.world.boundaries;
      terrainAt = this.world.terrainAt;
      spawnPoints = { player: start.spawn, enemies: [] };
      shieldAt = start.shield;
    }

    if (map) {
      this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    } else {
      this.physics.world.setBoundsCollision(false, false, false, false);
    }

    this.playerController = new PlayerController(this);
    let follow: Phaser.GameObjects.Sprite;
    if (roomId && spawns) {
      this.physics.pause();
      follow = this.createExplorers(spawns, terrainAt);
    } else {
      const spawn = spawnPoints.player ?? {
        x: (map?.widthInPixels ?? 0) / 2,
        y: (map?.heightInPixels ?? 0) / 2,
      };
      const player = this.createKnight(spawn, this.playerController, terrainAt);
      this.player = player;
      follow = player;
      const enemyGroup = this.physics.add.group();
      this.projectileSystem = new ProjectileSystem();
      this.projectileSystem.init(this);
      this.projectileSystem.attachBoundaries(this.boundaries);
      this.physics.add.overlap(
        player,
        this.projectileSystem.group,
        this
          .handlePlayerProjectile as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
        undefined,
        this,
      );
      EventBus.on(
        EventKeys.PROJECTILE_EXPLODED,
        this.handleProjectileExploded,
        this,
      );

      this.lootSystem = new LootSystem();
      this.lootSystem.init(this, player);

      player.setEnemyGroup(enemyGroup);
      const spawner = new SpawnManager(this, enemyGroup, player);
      if (this.world) {
        this.world.attachSpawner(spawner);
      } else if (spawnPoints.enemies.length > 0) {
        spawnPoints.enemies.forEach((ep) => {
          spawner.spawnEnemyAt(ep.x, ep.y, ep.type);
        });
      } else if (map) {
        spawner.spawnFallbackEnemies(map.widthInPixels, map.heightInPixels);
      }

      // Enemies ↔ Map collision (cliff boundaries)
      this.physics.add.collider(enemyGroup, this.boundaries);

      // Player ↔ Enemies (contact se damage)
      this.physics.add.overlap(
        player,
        enemyGroup,
        this
          .handlePlayerEnemyOverlap as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
        undefined,
        this,
      );

      this.spawnShieldPickup(player, spawnPoints, shieldAt);
      EventBus.on(EventKeys.PLAYER_DIED, this.handleGameOver, this);
      EventBus.on(EventKeys.ENEMY_DIED, this.handleEnemyDied, this);
    }

    // ============================================================
    // Step 8: Camera Setup — Player ko follow karo
    // ============================================================
    const camera = this.cameras.main;
    camera.startFollow(follow, true, 0.08, 0.08);
    if (map) {
      camera.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    } else {
      camera.removeBounds();
      camera.centerOn(follow.x, follow.y);
    }
    // Slight zoom out taaki player ko surrounding context mile
    this.cameras.main.setZoom(1.5);

    // ============================================================
    // Step 9: UIScene parallel overlay launch karo
    // ============================================================
    if (!this.scene.isActive(SceneKeys.UI)) {
      this.scene.launch(SceneKeys.UI);
    }

    // ============================================================
    // Step 10: EventBus listeners
    // ============================================================
    EventBus.on(EventKeys.PAUSE_REQUESTED, this.pauseGame, this);
    this.escapeKey = this.input.keyboard?.addKey(
      Phaser.Input.Keyboard.KeyCodes.ESC,
    );
    this.escapeKey?.on("down", this.pauseGame, this);
    this.events.once("shutdown", this.shutdown, this);
    if (this.startData.roomId) {
      EventBus.on(
        EventKeys.MULTIPLAYER_STATE_CHANGED,
        this.handleRoomState,
        this,
      );
      EventBus.on(EventKeys.CHAT_FOCUS_CHANGED, this.handleChatFocus, this);
      EventBus.on(EventKeys.LOCAL_PAUSE_CHANGED, this.setLocalPause, this);
      if (role === "host")
        EventBus.on(EventKeys.GUEST_INPUT, this.receiveInput, this);
      else EventBus.on(EventKeys.WORLD_SNAPSHOT, this.receiveSnapshot, this);
      window.addEventListener("blur", this.onBlur);
      window.addEventListener("focus", this.onFocus);
      // The socket can close between the lobby's start request and this scene's first frame.
      this.handleRoomState(multiplayerController.currentState);
    }

    // Initial broadcasts
    EventBus.emit(EventKeys.GOLD_CHANGED, runState.gold);
    EventBus.emit(
      EventKeys.PLAYER_HEALTH_CHANGED,
      this.player?.health.getCurrentHp() ?? PLAYER_CONFIG.maxHp,
      this.player?.health.getMaxHp() ?? PLAYER_CONFIG.maxHp,
    );
  }

  private createExplorers(
    spawns: SpawnGroup,
    terrainAt: TerrainQuery,
  ): Phaser.GameObjects.Sprite {
    const role = this.startData.role!;
    if (role !== "host") {
      this.snapshots = new SnapshotBuffer();
      this.sender = new GuestControls(
        this.startData.runId!,
        this.playerController,
      );
      for (const seat of Object.keys(spawns) as Role[]) {
        const { x, y } = spawns[seat]!;
        const idle = `${WARRIOR_PREFIX[seat]}-idle`;
        const sprite = this.add
          .sprite(x, y, idle)
          .setScale(0.5)
          .setDepth(y + 20)
          .play(idle);
        const shadow = this.add
          .ellipse(x, y + 20, 28, 12, 0x000000, 0.35)
          .setDepth(y + 19);
        this.replicas.set(seat, { sprite, shadow });
      }
      return this.replicas.get(role)!.sprite;
    }
    this.player = this.createKnight(
      spawns.host,
      this.playerController.explorationInput,
      terrainAt,
      WARRIOR_PREFIX.host,
    );
    for (const seat of Object.keys(spawns) as Role[]) {
      if (seat === "host") continue;
      const controls = new RemoteControls();
      const player = this.createKnight(
        spawns[seat]!,
        controls.input,
        terrainAt,
        WARRIOR_PREFIX[seat],
      );
      this.guests.set(seat, { player, controls });
    }
    return this.player;
  }

  private createKnight(
    spawn: { x: number; y: number },
    input: PlayerInput,
    terrainAt: TerrainQuery,
    prefix?: string,
  ): Player {
    const knight = new Player(this, spawn.x, spawn.y, input, prefix);
    knight.attachElevation(terrainAt, !this.startData.roomId);
    knight.setActive(!this.waitingForWorld);
    // Player ↔ Map collision (elevation-aware cliff & water boundaries)
    this.physics.add.collider(
      knight,
      this.boundaries,
      undefined,
      (player, wall) => {
        const type = (wall as Phaser.GameObjects.Zone).getData("boundaryType");
        const elevation = (player as Player).elevation;
        if (!elevation) return true;
        if (type === BoundaryType.SHORE) return elevation.isGrounded;
        if (type === BoundaryType.CLIFF) return !elevation.canClearCliff();
        return true; // true = collide
      },
      this,
    );

    return knight;
  }

  update(time: number) {
    if (!this.world) return;
    const now = performance.now();
    this.snapshots?.render(now, this.drawReplica);
    const center =
      this.player?.body?.center ??
      (this.startData.role && this.replicas.get(this.startData.role)?.sprite);
    if (!center) return;
    const peers = Array.from(
      this.guests.values(),
      (g) => g.player.body!.center,
    );
    this.world.update(time, center.x, center.y, peers);
    const { runId, spawns } = this.startData;
    if (!runId || !spawns) return;
    if (this.waitingForWorld) {
      if (
        !multiplayerController.localWorldReady &&
        this.world.areSpawnChunksReady(spawns)
      )
        multiplayerController.acknowledgeWorldReady(runId);
      return;
    }
    if (this.sender) {
      const frame = this.sender.frame(now);
      if (frame) multiplayerController.sendFrame(frame);
    } else if (this.player) {
      this.holdAtStreamingEdge(this.player);
      for (const { player } of this.guests.values())
        this.holdAtStreamingEdge(player);
      if (now < this.nextSnapshot) return;
      this.nextSnapshot = now + SNAPSHOT_MS;
      const knights = [describeKnight("host", this.player)];
      for (const [role, { player, controls }] of this.guests)
        knights.push(describeKnight(role, player, controls));
      multiplayerController.sendFrame({
        type: "world.snapshot",
        runId,
        tick: ++this.tick,
        knights,
      });
    }
  }

  private holdAtStreamingEdge(player: Player) {
    const body = player.body as Phaser.Physics.Arcade.Body;
    const { x, y } = body.center;
    const margin = WORLD_CONFIG.TILE_SIZE;
    // Clamp the next physics step even when the FSM reapplies held movement.
    for (const dx of [-margin, margin])
      for (const dy of [-margin, margin])
        if (!this.world!.hasGroundAt(x + dx, y + dy)) {
          body.setMaxSpeed(0);
          return;
        }
    body.setMaxSpeed(-1);
  }

  private receiveInput(frame: GuestInput) {
    if (this.waitingForWorld || frame.runId !== this.startData.runId) return;
    const peer = this.guests.get(frame.role);
    if (peer) peer.controls.accept(frame, !peer.player.elevation!.isGrounded);
  }

  private receiveSnapshot(frame: Snapshot) {
    if (this.waitingForWorld || frame.runId !== this.startData.runId) return;
    this.snapshots?.push(frame);
    const local = frame.knights.find((k) => k.role === this.startData.role);
    if (local) this.sender?.acknowledge(local.jumpId);
  }

  private drawReplica = (k: KnightState) => {
    const { sprite, shadow } = this.replicas.get(k.role)!;
    sprite
      .setPosition(k.x, k.y)
      .setDisplayOrigin(
        sprite.displayOriginX,
        sprite.height / 2 + k.z / sprite.scaleY,
      )
      .setDepth(k.y + 20)
      .setFlipX(k.flipX)
      .play(
        `${WARRIOR_PREFIX[k.role]}-${k.action === "idle" ? "idle" : "run"}`,
        true,
      );
    shadow
      .setPosition(k.x, k.y + 20)
      .setDepth(k.y + 19)
      .setScale(Math.max(0.4, 1 - k.z / 120));
  };

  // ─────────────────────────────────────────────────────────────────
  // Event Handlers
  // ─────────────────────────────────────────────────────────────────

  /** Player aur Enemy ka overlap — contact damage */
  private handlePlayerEnemyOverlap(
    playerObj: Phaser.GameObjects.GameObject,
    enemyObj: Phaser.GameObjects.GameObject,
  ) {
    const player = playerObj as Player;
    const enemy = enemyObj as Enemy;

    if (!player.active || !enemy.active) return;

    // Skip contact damage if player is jumping high enough
    if ((player.elevation?.z ?? 0) > ELEVATION_CONFIG.HIT_Z) return;

    if (enemy.attackMode !== "contact") return;

    const bodyP = player.body as Phaser.Physics.Arcade.Body;
    const bodyE = enemy.body as Phaser.Physics.Arcade.Body;
    if (!bodyP || !bodyE) return;

    // Knockback direction: enemy se player ki taraf
    const dirX = bodyP.center.x - bodyE.center.x;
    const dirY = bodyP.center.y - bodyE.center.y;
    const length = Math.sqrt(dirX * dirX + dirY * dirY) || 1;

    player.onDamaged(1, { x: dirX / length, y: dirY / length });
  }

  /** Enemy kills award score; LootSystem handles gold drops. */
  private handleEnemyDied(data: EnemyDiedPayload) {
    runState.addScore(data.scoreReward);
  }

  private handlePlayerProjectile(
    _playerObj: Phaser.GameObjects.GameObject,
    projectileObj: Phaser.GameObjects.GameObject,
  ) {
    const projectile = projectileObj as Projectile;
    if (!this.player?.active || !projectile.active) return;
    if ((this.player.elevation?.z ?? 0) > ELEVATION_CONFIG.HIT_Z) return;

    // if (projectile.behavior === "explosive") {
    //   this.projectileSystem.detonate(projectile);
    //   return;
    // }

    const body = projectile.body as Phaser.Physics.Arcade.Body;
    const speed = Math.hypot(body.velocity.x, body.velocity.y) || 1;
    this.player.onDamaged(projectile.damage, {
      x: body.velocity.x / speed,
      y: body.velocity.y / speed,
    });
    this.projectileSystem?.release(projectile);
  }

  private handleProjectileExploded(data: ProjectileExplodedPayload) {
    if (!this.player?.active) return;
    if ((this.player.elevation?.z ?? 0) > ELEVATION_CONFIG.HIT_Z) return;

    const body = this.player.body as Phaser.Physics.Arcade.Body;
    const dx = body.center.x - data.x;
    const dy = body.center.y - data.y;
    const distance = Math.hypot(dx, dy);
    if (distance > data.radius) return;

    const length = distance || 1;
    this.player.onDamaged(data.damage, { x: dx / length, y: dy / length });
  }

  private handleRoomState(state: MultiplayerState) {
    if (
      state.status !== "connected" ||
      state.room.roomId !== this.startData.roomId ||
      state.room.phase === "lobby" ||
      state.room.runId !== this.startData.runId
    ) {
      new PauseController(this).mainMenu();
    } else if (this.waitingForWorld && state.room.phase === "playing") {
      this.waitingForWorld = false;
      this.playerController.resetInputs();
      this.player?.setActive(true);
      for (const { player } of this.guests.values()) player.setActive(true);
      if (this.sender) this.playerController.onJumpPress = this.sender.press;
      this.physics.resume();
    }
  }

  private handleGameOver() {
    this.scene.stop(SceneKeys.UI);
    this.scene.stop(SceneKeys.GAME);
    this.scene.start(SceneKeys.GAME_OVER, this.startData);
  }

  private handleChatFocus(focused: boolean): void {
    this.playerController.setChatFocused(focused);
    if (focused) this.sendNeutral();
  }

  private sendNeutral() {
    if (this.waitingForWorld) return;
    const frame = this.sender?.frame(performance.now(), true);
    if (frame) multiplayerController.sendFrame(frame);
  }
  private setLocalPause(value: boolean) {
    this.menuOpen = value;
    this.syncControls();
  }
  private onBlur = () => {
    this.blurred = true;
    this.syncControls();
  };
  private onFocus = () => {
    this.blurred = false;
    this.syncControls();
  };
  private syncControls() {
    this.playerController.setSuspended(this.menuOpen || this.blurred);
    this.sendNeutral();
  }

  private pauseGame(): void {
    if (
      this.waitingForWorld ||
      this.playerController.isChatFocused ||
      !this.scene.isActive(SceneKeys.GAME) ||
      this.scene.isActive(SceneKeys.PAUSE)
    )
      return;
    if (this.startData.roomId) this.setLocalPause(true);
    else this.scene.pause(SceneKeys.GAME);
    this.scene.launch(SceneKeys.PAUSE);
  }

  shutdown() {
    if (this.startData.roomId) {
      EventBus.off(
        EventKeys.MULTIPLAYER_STATE_CHANGED,
        this.handleRoomState,
        this,
      );
      EventBus.off(EventKeys.CHAT_FOCUS_CHANGED, this.handleChatFocus, this);
      EventBus.off(EventKeys.GUEST_INPUT, this.receiveInput, this);
      EventBus.off(EventKeys.WORLD_SNAPSHOT, this.receiveSnapshot, this);
      EventBus.off(EventKeys.LOCAL_PAUSE_CHANGED, this.setLocalPause, this);
      window.removeEventListener("blur", this.onBlur);
      window.removeEventListener("focus", this.onFocus);
      const state = multiplayerController.currentState;
      if (
        state.status === "connected" &&
        state.room.phase !== "lobby" &&
        state.room.roomId === this.startData.roomId &&
        state.room.runId === this.startData.runId
      )
        multiplayerController.leave();
    }
    EventBus.off(EventKeys.PLAYER_DIED, this.handleGameOver, this);
    EventBus.off(EventKeys.ENEMY_DIED, this.handleEnemyDied, this);
    EventBus.off(EventKeys.PAUSE_REQUESTED, this.pauseGame, this);
    this.escapeKey?.off("down", this.pauseGame, this);
    EventBus.off(
      EventKeys.PROJECTILE_EXPLODED,
      this.handleProjectileExploded,
      this,
    );
    this.projectileSystem?.destroy();
    this.lootSystem?.destroy();
    this.projectileSystem = undefined;
    this.lootSystem = undefined;
    this.playerController?.destroy();
    this.player = undefined;
    this.guests.clear();
    this.replicas.clear();
    this.sender = undefined;
    this.snapshots = undefined;
    this.world?.destroy();
    this.world = undefined;
    this.audioSystem.destroy();
  }

  /** Spawn a floating shield pickup between player and enemies */
  private spawnShieldPickup(
    player: Player,
    spawnPoints: {
      player: { x: number; y: number } | null;
      enemies: { x: number; y: number; type: string }[];
    },
    shieldAt?: { x: number; y: number },
  ) {
    const p = spawnPoints.player;
    if (!p) return;

    // Place shield halfway between player spawn and first enemy (or offset from player)
    const e = spawnPoints.enemies[0];
    const sx = shieldAt?.x ?? (e ? (p.x + e.x) / 2 : p.x + 128);
    const sy = shieldAt?.y ?? (e ? (p.y + e.y) / 2 : p.y - 64);

    const shield = this.add.sprite(sx, sy, `${AssetKeys.SHIELD_PICKUP}-1`);
    shield.play(AssetKeys.SHIELD_PICKUP);
    shield.setDepth(this.world ? sy : 15);
    // Floating bob
    this.tweens.add({
      targets: shield,
      y: sy - 8,
      duration: 800,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
    this.physics.add.existing(shield, true);

    this.physics.add.overlap(player, shield, () => {
      shield.destroy();
      player.pickupShield();
    });
  }
}
