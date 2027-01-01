import assert from "node:assert/strict";
import { EventEmitter, getEventListeners } from "node:events";
import { test } from "node:test";
import { createServer } from "vite";

test("multiplayer lobby", async (t) => {
  // Use the real scene, controller, EventBus and room protocol without a canvas.
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
    ssr: { noExternal: ["phaser"] },
    plugins: [
      {
        name: "lobby-test-controls",
        enforce: "pre",
        resolveId(id) {
          if (
            id === "phaser" ||
            id.includes("/ui/primitives/") ||
            id.endsWith("/ui/components/ChatPanel")
          )
            return "\0controls";
        },
        load(id) {
          if (id !== "\0controls") return;
          return `
          import { EventEmitter } from "node:events";
          export default {
            Scene: class {}, Events: { EventEmitter },
            Physics: { Arcade: { Sprite: class {} } },
            GameObjects: { Zone: class {} },
            Math: { Vector2: class {} },
            Input: { Keyboard: { KeyCodes: {}, JustDown: key => key.isDown } },
          };
          class Control extends EventEmitter {
            constructor(scene, x, y, props) {
              super();
              this.setProps(props);
              if(props.label!=="REMOVE" || !scene.controls.REMOVE)scene.controls[props.label ?? props.placeholder] = this;
            }
            setScale(scale) { this.scale = scale; return this }
            setPosition(x, y) { this.x = x; this.y = y; return this }
            setX(value) { this.x = value; return this }
            setProps(props) { Object.assign(this, props) }
            setVisible(value) { this.visible = value; return this }
            add(list) { this.list = (this.list ?? []).concat(list) }
            blur() {}
          }
          export class ChatPanel extends Control {
            constructor(scene, x, y, props) {
              super(scene, x, y, props);
              scene.controls.chat = this;
            }
            clearDraft() { this.draft = "" }
            blur() { this.focused = false }
          }
          export {Control as AssetButton, Control as AssetPanel, Control as Panel,
            Control as AssetsTextInput, Control as RibbonHeader};
        `;
        },
      },
    ],
  });
  t.after(() => vite.close());
  const { LobbyScene } = await vite.ssrLoadModule("/src/scenes/LobbyScene.ts");
  const { multiplayerController: controller } = await vite.ssrLoadModule(
    "/src/ui/controllers/MultiplayerController.ts",
  );
  const { RoomChatController } = await vite.ssrLoadModule(
    "/src/ui/controllers/RoomChatController.ts",
  );
  const { ChatPanel } = await vite.ssrLoadModule(
    "/src/ui/components/ChatPanel",
  );
  const { EventBus } = await vite.ssrLoadModule("/src/events/EventBus.ts");
  const { EventKeys } = await vite.ssrLoadModule("/src/constants/EventKeys.ts");
  const { GuestControls, RemoteControls, SnapshotBuffer, SNAPSHOT_MS } =
    await vite.ssrLoadModule("/src/systems/RoomMovement.ts");
  await t.test(
    "guest input cadence is independent of display refresh rate",
    () => {
      const local = {
        getMovementDirection: () => ({ x: -1, y: 1 }),
        jumpHeld: true,
      };
      for (const fps of [30, 60, 120]) {
        const sender = new GuestControls("run", local);
        const sent = [];
        for (let i = 0; i < fps; i++) {
          const frame = sender.frame((1000 * i) / fps);
          if (frame) sent.push(frame);
        }
        assert.equal(sent.length, 20);
        assert.equal(sent.at(-1).seq, 20);
        assert.equal(sent[0].moveX, -1);
        assert.equal(sent[0].jumpHeld, true);
      }
    },
  );
  await t.test(
    "a short jump survives packet loss once and stale input stops",
    (t) => {
      let now = 1000;
      t.mock.method(performance, "now", () => now);
      const sender = new GuestControls("run", {
        getMovementDirection: () => ({ x: 1, y: 0 }),
        jumpHeld: false,
      });
      const remote = new RemoteControls();
      sender.press();
      assert.equal(sender.frame(now).jumpId, 1);
      now += 50;
      const retry = sender.frame(now);
      remote.accept(retry, false);
      assert.equal(remote.input.isJumpJustPressed(), true);
      now += 50;
      remote.accept(sender.frame(now), false);
      assert.equal(remote.input.isJumpJustPressed(), false);
      sender.acknowledge(remote.jumpId);
      sender.press();
      now += 50;
      remote.accept(sender.frame(now), true);
      assert.equal(remote.input.isJumpJustPressed(), false);
      assert.equal(remote.jumpId, 2);
      now += 249;
      assert.equal(remote.input.getMovementDirection().x, 1);
      remote.accept(retry, false);
      now++;
      assert.equal(remote.input.getMovementDirection().x, 0);
      sender.press();
      const stop = sender.frame(now, true);
      assert.deepEqual(
        [stop.moveX, stop.moveY, stop.jumpHeld, stop.jumpId],
        [0, 0, false, 0],
      );
      assert.equal(sender.frame(now + 50).jumpId, 0);
    },
  );
  await t.test(
    "replicas interpolate signed ground position and height without sweeping across respawns",
    () => {
      const buffer = new SnapshotBuffer();
      const sample = (tick, x, respawn = 0) => ({
        tick,
        knights: [{ x, y: -x, z: x + 32, respawn }],
      });
      buffer.push(sample(1, -32), 0);
      buffer.push(sample(2, 32), 100);
      buffer.push(sample(1, 800), 110);
      let p;
      const render = (t) => buffer.render(t + SNAPSHOT_MS, (k) => (p = k));
      render(50);
      assert.ok(
        Math.abs(p.x) < 1e-8 &&
          Math.abs(p.y) < 1e-8 &&
          Math.abs(p.z - 32) < 1e-8,
      );
      render(160);
      assert.equal(p.x, 32);
      buffer.push(sample(3, 800, 1), 200);
      render(175);
      assert.equal(p.x, 800);
    },
  );
  await t.test(
    "chat focus releases held controls and blocks keyboard and touch actions",
    async () => {
      const { PlayerController, NEUTRAL_INPUT } = await vite.ssrLoadModule(
        "/src/entities/player/PlayerController.ts",
      );
      const key = Object.assign(new EventEmitter(), { isDown: false });
      const directions = { left: key, right: key, up: key, down: key };
      const keyboard = {
        createCursorKeys: () => directions,
        addKeys: () => directions,
        addKey: () => key,
        removeKey() {},
        resetKeys() {
          key.isDown = false;
        },
      };
      const before = EventBus.listenerCount(EventKeys.TOUCH_INPUT);
      const player = new PlayerController({ input: { keyboard } });
      const local = player.explorationInput;
      assert.equal(EventBus.listenerCount(EventKeys.TOUCH_INPUT), before + 1);
      const touch = (action) =>
        EventBus.emit(EventKeys.TOUCH_INPUT, { action, down: true });
      const neutral = () => {
        assert.deepEqual(player.getMovementDirection(), { x: 0, y: 0 });
        assert.equal(player.isAttackPressed(), false);
        assert.equal(player.isJumpJustPressed(), false);
        assert.equal(player.isSpecialPressed(), false);
        assert.equal(player.isDefensePressed(), false);
        assert.equal(player.isDefenseDown(), false);
      };
      touch("up");
      touch("jump");
      assert.equal(player.getMovementDirection().y, -1);
      key.isDown = true;
      player.setChatFocused(true);
      assert.equal(key.isDown, false);
      assert.equal(player.isChatFocused, true);
      key.isDown = true;
      for (const action of ["right", "attack", "defend", "jump"]) touch(action);
      neutral();
      player.setChatFocused(false);
      neutral();
      touch("right");
      touch("attack");
      touch("jump");
      touch("defend");
      assert.deepEqual(NEUTRAL_INPUT.getMovementDirection(), { x: 0, y: 0 });
      assert.equal(NEUTRAL_INPUT.isJumpJustPressed(), false);
      assert.deepEqual(local.getMovementDirection(), { x: 1, y: 0 });
      assert.equal(local.isJumpJustPressed(), true);
      assert.equal(local.isJumpJustPressed(), false);
      for (const source of [local, NEUTRAL_INPUT]) {
        assert.equal(source.isAttackPressed(), false);
        assert.equal(source.isDefensePressed(), false);
        assert.equal(source.isDefenseDown(), false);
      }
      assert.equal(player.getMovementDirection().x, 1);
      assert.equal(player.isAttackPressed(), true);
      assert.equal(player.isDefenseDown(), true);
      player.destroy();
      assert.equal(EventBus.listenerCount(EventKeys.TOUCH_INPUT), before);
    },
  );
  await t.test("exploration water respawns without solo damage", async () => {
    const { Player } = await vite.ssrLoadModule(
      "/src/entities/player/Player.ts",
    );
    const knight = { addComponent() {}, fellInWater: t.mock.fn() };
    Player.prototype.attachElevation.call(knight, () => 0, false);
    const respawn = t.mock.method(knight.elevation, "respawn", () => {});
    knight.elevation.onWater();
    assert.equal(respawn.mock.callCount(), 1);
    assert.equal(knight.fellInWater.mock.callCount(), 0);
    Player.prototype.attachElevation.call(knight, () => 0);
    knight.elevation.onWater();
    assert.equal(knight.fellInWater.mock.callCount(), 1);
  });
  const scene = new LobbyScene();
  const controls = (scene.controls = {});
  scene.events = new EventEmitter();
  scene.scale = Object.assign(new EventEmitter(), { width: 800, height: 600 });
  scene.input = { keyboard: new EventEmitter() };
  let removalTimeout;
  scene.time = {
    delayedCall(ms, callback) {
      assert.equal(ms, 3000);
      assert.equal(removalTimeout, undefined);
      removalTimeout = callback;
      return {
        remove() {
          removalTimeout = undefined;
        },
      };
    },
  };
  let dialog;
  const display = {
    setScale(scale) {
      this.scale = scale;
      return this;
    },
    setY() {
      return this;
    },
    setOrigin() {
      return this;
    },
    setX() {
      return this;
    },
    setColor() {
      return this;
    },
    setVisible(visible) {
      this.visible = visible;
      return this;
    },
  };
  scene.add = {
    rectangle: () => ({
      setOrigin() {
        return this;
      },
      setInteractive() {
        return this;
      },
      setSize() {},
      input: { hitArea: { setSize() {} } },
    }),
    text: (_x, _y, text) => ({
      ...display,
      text,
      setText(value) {
        this.text = value;
        this.width = value.length * 24;
      },
    }),
    image: (_x, _y, key) => ({
      ...display,
      key,
      setTexture(value) {
        this.key = value;
        return this;
      },
      setDisplaySize() {},
    }),
    container: (_x, _y, list) => {
      dialog = {
        ...display,
        list,
        setPosition(x, y) {
          this.x = x;
          this.y = y;
          return this;
        },
        setScale(scale) {
          this.scale = scale;
        },
      };
      return dialog;
    },
  };
  function visible(item) {
    if (item.visible === false) return [];
    return item.list ? item.list.flatMap(visible) : [item];
  }
  const labels = () =>
    visible(dialog)
      .map((item) => item.text)
      .filter(Boolean);
  const avatars = () =>
    visible(dialog)
      .map((item) => item.key)
      .filter(Boolean);
  const sockets = [];
  class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = Socket.OPEN;
    sent = [];
    closeCalls = 0;
    constructor() {
      sockets.push(this);
    }
    close(code) {
      this.closeCalls++;
      this.readyState = Socket.CLOSING;
      this.closeCode = code;
      this.closed = true;
    }
    send(message) {
      this.sent.push(JSON.parse(message));
    }
  }
  const originalSocket = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  globalThis.location = { origin: "http://localhost:8888" };
  globalThis.window = Object.assign(new EventTarget(), {
    setTimeout,
    clearTimeout,
  });
  const pageListeners = () => getEventListeners(window, "pagehide").length;
  t.after(() => {
    globalThis.WebSocket = originalSocket;
    delete globalThis.location;
    delete globalThis.window;
  });
  const code = "ABCD2345";
  const grant = (role) =>
    Response.json({
      success: true,
      role,
      code,
      roomId: "room",
      ticket: crypto.randomUUID(),
      socketUrl: "ws://127.0.0.1/socket/" + "a".repeat(64),
    });
  const host = {
    role: "host",
    username: "W".repeat(20),
    avatarId: 1,
    ready: false,
  };
  const guestPlayer = {
    role: "guest",
    username: "Bob",
    avatarId: 28,
    ready: false,
  };
  const guestSeatId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const spawns = { host: { tx: -3, ty: -3 }, guest: { tx: -2, ty: -3 } };
  const state = (
    role,
    roster = [host, guestPlayer],
    players = roster.length,
    phase = "lobby",
    seed = 0,
    seatId = guestSeatId,
  ) => ({
    data: JSON.stringify({
      type: "room.state",
      protocolVersion: 6,
      generatorVersion: 1,
      guestSeatIds:
        role === "host" && players === 2 && phase === "lobby"
          ? [seatId]
          : undefined,
      phase,
      roomId: "room",
      runId: phase !== "lobby" ? runId : undefined,
      spawns: phase !== "lobby" ? spawns : undefined,
      seed,
      players,
      roster,
      role,
    }),
  });
  const chat = (id, sender = "guest") => ({
    data: JSON.stringify({ type: "chat.message", id, sender, text: "Hi" }),
  });
  const chatError = (code) => ({
    data: JSON.stringify({ type: "chat.error", code }),
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => grant("guest"));
  scene.create();
  const feedback = dialog.list.at(-1);
  assert.equal(controls.chat.visible, false);
  assert.equal(controls.chat.disabled, true);
  assert.equal(controls.REMOVE.visible, false);

  await t.test(
    "host leaving replaces room details and enables retry",
    async () => {
      await Promise.all([controller.connect(code), controller.connect(code)]);
      assert.equal(fetch.mock.callCount(), 1);
      assert.equal(feedback.text, "Connecting...");
      const guest = sockets[0];
      guest.onmessage(state("guest"));
      assert.equal(controls.JOIN.disabled, true);
      assert.equal(controls.JOIN.visible, false);
      assert.deepEqual(avatars(), ["avatar_01", "avatar_28"]);
      for (const label of [
        code,
        "Players: 2/5     Ready: 0/2",
        "HOST",
        host.username,
        "GUEST (You)",
        "Bob",
      ])
        assert.ok(labels().includes(label), label);
      guest.onclose({ code: 1000, reason: "host_left" });
      assert.equal(pageListeners(), 0);
      assert.equal(feedback.text, "Host closed the room.");
      assert.deepEqual(avatars(), []);
      assert.equal(controls.READY.visible, false);
      assert.equal(controls.READY.disabled, true);
      assert.ok(!labels().includes("Bob"));
      for (const key of ["JOIN", "CREATE ROOM", "Invite code"]) {
        assert.equal(controls[key].disabled, false);
        assert.equal(controls[key].visible, true);
      }
    },
  );

  await t.test(
    "an unsupported room protocol explains how to recover and enables retry",
    async () => {
      await controller.connect(code);
      const socket = sockets.at(-1);
      socket.onopen();
      assert.equal(socket.sent[0].type, "room.auth");
      assert.equal(socket.sent[0].protocolVersion, 6);
      assert.equal(socket.sent[0].generatorVersion, 1);
      socket.onclose({ code: 4406, reason: "unsupported_version" });
      assert.match(feedback.text, /Unsupported game version.*Reload/);
      assert.equal(controls.JOIN.disabled, false);
      assert.equal(pageListeners(), 0);
    },
  );

  await t.test(
    "pagehide cancels a pending reservation without opening a socket",
    async () => {
      const before = sockets.length;
      const pending = controller.connect(code);
      const signal = fetch.mock.calls.at(-1).arguments[1].signal;
      assert.equal(pageListeners(), 1);
      window.dispatchEvent(new Event("pagehide"));
      assert.equal(signal.aborted, true);
      await pending;
      assert.equal(sockets.length, before);
      assert.equal(controller.currentState.status, "idle");
      assert.equal(pageListeners(), 0);
    },
  );

  await t.test(
    "leaving during session restoration prevents a reservation retry",
    async (t) => {
      const { authService } = await vite.ssrLoadModule(
        "/src/services/AuthService.ts",
      );
      t.mock.method(authService, "restoreSession", async () => {
        controller.leave();
        return { status: "authenticated", user: { id: "first" } };
      });
      const calls = fetch.mock.callCount();
      fetch.mock.mockImplementationOnce(
        async () => new Response(null, { status: 401 }),
      );
      await controller.connect(code);
      assert.equal(fetch.mock.callCount(), calls + 1);
      assert.equal(controller.currentState.status, "idle");
      assert.equal(pageListeners(), 0);
    },
  );

  await t.test(
    "leaving twice and late socket events cannot revive a disposed room",
    async (t) => {
      const { openRoom } = await vite.ssrLoadModule(
        "/src/services/RoomService.ts",
      );
      const clear = t.mock.method(window, "clearTimeout");
      for (const status of [
        Socket.CONNECTING,
        Socket.OPEN,
        Socket.CLOSING,
        Socket.CLOSED,
      ]) {
        const connection = await openRoom(code, {
          state: assert.fail,
          closed: assert.fail,
        });
        const socket = sockets.at(-1);
        socket.readyState = status;
        const count = clear.mock.callCount();
        connection.leave();
        connection.leave();
        assert.equal(clear.mock.callCount(), count + 1);
        assert.equal(socket.closeCalls, status < Socket.CLOSING ? 1 : 0);
        socket.readyState = Socket.OPEN;
        socket.onopen();
        socket.onmessage(state("guest"));
        socket.onclose({ code: 1000, reason: "left" });
        assert.deepEqual(socket.sent, []);
      }
    },
  );

  await t.test(
    "each active room owns one pagehide listener and leaves once",
    async () => {
      for (let i = 0; i < 3; i++) {
        await controller.connect(code);
        const socket = sockets.at(-1);
        socket.onmessage(state("guest"));
        assert.equal(pageListeners(), 1);
        window.dispatchEvent(new Event("blur"));
        assert.equal(controller.currentState.status, "connected");
        window.dispatchEvent(new Event("pagehide"));
        controller.leave();
        socket.onclose({ code: 1000, reason: "left" });
        assert.equal(socket.closeCalls, 1);
        assert.deepEqual(socket.sent, [{ type: "room.leave" }]);
        assert.equal(controller.currentState.status, "idle");
        assert.equal(pageListeners(), 0);
      }
    },
  );

  await t.test(
    "chat sends only while connected and publishes each server confirmation once",
    async (t) => {
      const updates = [];
      const record = (snapshot) => {
        assert.equal(snapshot, controller.currentChat);
        updates.push(snapshot);
      };
      EventBus.on(EventKeys.MULTIPLAYER_CHAT_CHANGED, record);
      t.after(() => EventBus.off(EventKeys.MULTIPLAYER_CHAT_CHANGED, record));
      assert.equal(controller.sendChat("Hi"), false);
      const pending = controller.connect(code);
      assert.equal(controller.sendChat("Hi"), false);
      await pending;
      const socket = sockets.at(-1);
      assert.equal(controller.sendChat("Hi"), false);
      socket.onmessage(state("guest"));
      assert.equal(controller.sendChat("  "), false);
      assert.equal(controller.sendChat("x".repeat(201)), false);
      assert.equal(controller.sendChat(" Hi "), true);
      assert.deepEqual(socket.sent, [
        { type: "chat.send", clientMessageId: 1, text: "Hi" },
      ]);
      assert.deepEqual(controller.currentChat.messages, []);
      assert.equal(updates.length, 0);

      socket.onmessage(chat(4));
      socket.onmessage(chat(4));
      socket.onmessage(chat(3, "host"));
      socket.onmessage(chat(5, "host"));
      assert.equal(updates.length, 2);
      assert.equal(updates[0].messages.length, 1);
      assert.deepEqual(controller.currentChat.messages, [
        { id: 4, sender: "guest", text: "Hi" },
        { id: 5, sender: "host", text: "Hi" },
      ]);
      controller.leave();
      assert.equal(updates.length, 3);
      assert.deepEqual(updates[2], { messages: [], peerMuted: false });
    },
  );

  await t.test(
    "lobby chat sends once across roster updates and waits for the echo",
    async () => {
      const panel = controls.chat;
      await controller.connect(code);
      assert.equal(panel.visible, false);
      const socket = sockets.at(-1);
      socket.onmessage(state("guest"));
      assert.equal(panel.visible, true);
      assert.equal(panel.disabled, false);
      assert.equal(panel.scale, dialog.scale);
      const frame = dialog.list[0];
      assert.ok(
        panel.x - (panel.width * panel.scale) / 2 >
          dialog.x + (frame.width * dialog.scale) / 2,
      );
      assert.equal(panel.y, dialog.y);
      panel.draft = "Hi";
      panel.focused = true;
      socket.onmessage(state("guest", [{ ...host, ready: true }, guestPlayer]));
      socket.onmessage(chat(1, "host"));
      assert.equal(panel.draft, "Hi");
      assert.equal(panel.focused, true);
      panel.emit("send", panel.draft);
      assert.deepEqual(socket.sent, [
        { type: "chat.send", clientMessageId: 1, text: "Hi" },
      ]);
      assert.equal(panel.draft, "");
      assert.deepEqual(panel.messages, [
        { id: 1, text: "Hi", sender: "Host", isLocal: false },
      ]);
      socket.onmessage(chat(2));
      socket.onmessage(chat(2));
      assert.equal(panel.messages.length, 2);
      assert.deepEqual(panel.messages[1], {
        id: 2,
        text: "Hi",
        sender: "You",
        isLocal: true,
      });

      Object.assign(scene.scale, { width: 390, height: 844 });
      scene.scale.emit("resize");
      assert.equal(panel.x, dialog.x);
      assert.ok(
        panel.y - (panel.height * panel.scale) / 2 >
          dialog.y + (frame.height * dialog.scale) / 2,
      );
      assert.ok(
        panel.y + (panel.height * panel.scale) / 2 <= scene.scale.height,
      );
      Object.assign(scene.scale, { width: 800, height: 600 });
      scene.scale.emit("resize");
      socket.readyState = Socket.CLOSING;
      panel.draft = "Retry";
      panel.emit("send", panel.draft);
      assert.equal(panel.draft, "Retry");
      assert.match(panel.feedback, /not sent/);
      socket.onclose({ code: 1006 });
      assert.equal(panel.visible, false);
      assert.equal(panel.disabled, true);
      assert.equal(panel.focused, false);
      assert.equal(panel.draft, "");
      assert.equal(panel.feedback, "");
      assert.deepEqual(panel.messages, []);
      assert.equal(dialog.x, scene.scale.width / 2);
    },
  );

  await t.test(
    "mute is local, ignores replays and preserves the sender's confirmations",
    async () => {
      const panel = controls.chat;
      controller.setPeerMuted(true);
      assert.equal(controller.currentChat.peerMuted, false);
      await controller.connect(code);
      const socket = sockets.at(-1);
      socket.onmessage(state("guest"));
      assert.equal(panel.canMute, true);
      socket.onmessage(chat(1, "host"));
      socket.onmessage(chatError("rate_limited"));
      panel.emit("toggleMute");
      const muted = controller.currentChat;
      assert.equal(panel.peerMuted, true);
      assert.equal(muted.error, "rate_limited");
      controller.setPeerMuted(true);
      socket.onmessage(chat(2, "host"));
      assert.equal(controller.currentChat, muted);
      assert.deepEqual(socket.sent, []);
      panel.emit("send", "Hi");
      socket.onmessage(chat(3));
      assert.equal(panel.peerMuted, true);
      assert.equal(panel.feedback, "");
      socket.onmessage(chat(4, "host"));
      panel.emit("toggleMute");
      assert.equal(panel.peerMuted, false);
      socket.onmessage(chat(4, "host"));
      socket.onmessage(chat(5, "host"));
      assert.deepEqual(
        panel.messages.map((m) => m.id),
        [1, 3, 5],
      );
      assert.equal(socket.sent.length, 1);
      controller.leave();
    },
  );

  await t.test(
    "mute resets on guest departure and on leaving an empty chat",
    async () => {
      const panel = controls.chat;
      fetch.mock.mockImplementationOnce(async () => grant("host"));
      await controller.connect();
      const socket = sockets.at(-1);
      socket.onmessage(state("host", [host]));
      assert.equal(panel.canMute, false);
      controller.setPeerMuted(true);
      assert.equal(controller.currentChat.peerMuted, false);
      socket.onmessage(state("host"));
      assert.equal(panel.canMute, true);
      panel.emit("toggleMute");
      socket.onmessage(chat(1));
      assert.equal(panel.peerMuted, true);
      socket.onmessage(state("host", [host]));
      assert.equal(panel.peerMuted, false);
      assert.equal(panel.canMute, false);
      socket.onmessage(
        state("host", [host, { ...guestPlayer, username: "Eve" }]),
      );
      assert.equal(panel.canMute, true);
      assert.equal(panel.peerMuted, false);
      panel.emit("toggleMute");
      controller.leave();
      assert.deepEqual(controller.currentChat, {
        messages: [],
        peerMuted: false,
      });
      assert.equal(panel.canMute, false);
      await controller.connect(code);
      sockets.at(-1).onmessage(state("guest"));
      sockets.at(-1).onmessage(chat(1, "host"));
      assert.equal(panel.messages.length, 1);
      controller.leave();
    },
  );

  await t.test("chat keeps only the latest 50 confirmed messages", async () => {
    await controller.connect(code);
    const socket = sockets.at(-1);
    socket.onmessage(state("guest"));
    for (let id = 1; id <= 100; id++) {
      socket.onmessage(chat(id));
      const { messages } = controller.currentChat;
      assert.equal(messages.length, Math.min(50, id));
      assert.equal(messages[0].id, Math.max(1, id - 49));
      assert.equal(messages.at(-1).id, id);
    }
    controller.leave();
  });

  await t.test(
    "chat errors survive peer replies and clear on local confirmation or disconnect",
    async () => {
      await controller.connect(code);
      const old = sockets.at(-1);
      old.onmessage(state("guest"));
      old.onmessage(chat(1));
      const history = controller.currentChat.messages;
      old.onmessage(chatError("invalid_message"));
      assert.match(controls.chat.feedback, /1–200/);
      assert.equal(controller.currentChat.error, "invalid_message");
      assert.equal(controller.currentChat.messages, history);
      old.onmessage(chatError("rate_limited"));
      old.onmessage(chat(2, "host"));
      assert.match(controls.chat.feedback, /Slow down/);
      assert.equal(controller.currentChat.error, "rate_limited");
      assert.equal(controller.sendChat("Hi"), true);
      assert.equal(controller.currentChat.error, "rate_limited");
      old.onmessage(chat(3));
      assert.equal(controls.chat.feedback, "");
      assert.equal(controller.currentChat.error, undefined);
      assert.equal(controller.currentChat.messages.length, 3);
      old.onmessage(chatError("rate_limited"));
      old.onclose({ code: 1006 });
      assert.deepEqual(controller.currentChat, {
        messages: [],
        peerMuted: false,
      });
      assert.equal(controller.sendChat("Hi"), false);

      await controller.connect(code);
      const fresh = sockets.at(-1);
      fresh.onmessage(state("guest"));
      old.onmessage(chat(99));
      old.onmessage(chatError("rate_limited"));
      fresh.onmessage(chat(1));
      assert.equal(controller.currentChat.error, undefined);
      assert.deepEqual(
        controller.currentChat.messages.map((m) => m.id),
        [1],
      );
      controller.leave();
    },
  );

  await t.test(
    "Ready waits for this player's confirmation and resets when the guest leaves",
    async () => {
      const button = controls.READY;
      assert.equal(controller.setReady(true), false);
      fetch.mock.mockImplementationOnce(async () => grant("host"));
      await controller.connect();
      const socket = sockets.at(-1);
      socket.onmessage(state("host", [host]));
      assert.equal(button.visible, true);
      assert.equal(controls["START GAME"].visible, false);
      assert.equal(controller.startGame(), false);
      assert.equal(button.disabled, true);
      assert.equal(controller.setReady(true), false);
      socket.onmessage(state("host"));
      assert.equal(controls["START GAME"].visible, true);
      assert.equal(controls["START GAME"].disabled, true);
      assert.equal(controller.setReady(false), false);
      assert.equal(button.disabled, false);
      assert.equal(labels().filter((label) => label === "NOT READY").length, 2);
      button.emit("click");
      button.emit("click");
      assert.deepEqual(socket.sent, [{ type: "room.ready", ready: true }]);
      socket.onmessage(chat(1));
      assert.equal(controller.canSetReady, false);
      assert.equal(button.disabled, true);
      assert.equal(button.label, "READY");
      const readyGuest = { ...guestPlayer, ready: true };
      socket.onmessage(state("host", [host, readyGuest]));
      assert.equal(button.disabled, true);
      assert.equal(button.label, "READY");
      socket.onmessage(state("host", [{ ...host, ready: true }, readyGuest]));
      assert.equal(button.disabled, false);
      assert.equal(button.label, "UNREADY");
      assert.equal(controls["START GAME"].disabled, false);
      assert.ok(labels().some((label) => label.includes("Ready: 2/2")));
      assert.equal(labels().filter((label) => label === "READY").length, 2);
      button.emit("click");
      assert.deepEqual(socket.sent[1], { type: "room.ready", ready: false });
      assert.equal(controls["START GAME"].disabled, true);
      assert.equal(controller.startGame(), false);
      socket.onmessage(state("host", [host]));
      assert.equal(button.disabled, true);
      assert.equal(button.label, "READY");
      socket.onmessage(state("host"));
      assert.equal(button.disabled, false);
      socket.readyState = 2;
      assert.equal(controller.setReady(true), false);
      assert.equal(socket.sent.length, 2);
      controller.leave();
    },
  );

  await t.test(
    "host removal expires, targets the confirmed guest and waits for the roster",
    async () => {
      const button = controls.REMOVE;
      fetch.mock.mockImplementationOnce(async () => grant("host"));
      await controller.connect();
      const socket = sockets.at(-1);
      socket.onmessage(state("host", [host]));
      assert.equal(button.visible, false);
      assert.equal(controller.canRemoveGuest, false);
      socket.onmessage(state("host"));
      assert.equal(button.visible, true);
      assert.equal(button.disabled, false);
      button.emit("click");
      assert.equal(button.label, "CONFIRM?");
      removalTimeout();
      assert.equal(button.label, "REMOVE");
      button.emit("click");
      assert.deepEqual(socket.sent, []);
      socket.onmessage(state("host", [host]));
      assert.equal(removalTimeout, undefined);
      assert.equal(button.visible, false);
      const nextId = crypto.randomUUID();
      const pair = [host, guestPlayer].map((p) => ({ ...p, ready: true }));
      socket.onmessage(state("host", pair, 2, "lobby", 0, nextId));
      assert.equal(controller.removeGuest(guestSeatId), false);
      assert.equal(button.label, "REMOVE");
      button.emit("click");
      assert.deepEqual(socket.sent, []);
      button.emit("click");
      assert.equal(removalTimeout, undefined);
      assert.equal(button.disabled, true);
      assert.equal(controller.currentState.room.players, 2);
      assert.equal(controller.startGame(), false);
      assert.equal(controller.setReady(false), false);
      socket.onmessage(state("host", pair, 2, "lobby", 0, nextId));
      assert.equal(controller.removeGuest(nextId), false);
      button.emit("click");
      assert.deepEqual(socket.sent, [
        { type: "room.remove_guest", guestSeatId: nextId },
      ]);
      socket.onmessage(state("host", [host]));
      assert.equal(button.visible, false);
      assert.equal(controller.localReady, false);
      socket.onmessage(state("host"));
      assert.equal(controller.canRemoveGuest, true);
      controller.leave();
    },
  );

  await t.test(
    "a removed guest sees the reason, clears chat and can rejoin",
    async () => {
      await controller.connect(code);
      const socket = sockets.at(-1);
      socket.onmessage(state("guest"));
      assert.equal(controls.REMOVE.visible, false);
      assert.equal(controls.REMOVE.disabled, true);
      assert.equal(controller.removeGuest(guestSeatId), false);
      socket.onmessage(chat(1, "host"));
      controller.setPeerMuted(true);
      socket.onmessage(chatError("rate_limited"));
      controls.chat.draft = "Unsent";
      assert.equal(controller.currentChat.peerMuted, true);
      assert.equal(controller.currentChat.error, "rate_limited");
      socket.onclose({ code: 4403, reason: "removed_by_host" });
      assert.equal(feedback.text, "You were removed by the host.");
      assert.equal(controls.JOIN.disabled, false);
      assert.deepEqual(controller.currentChat, {
        messages: [],
        peerMuted: false,
      });
      assert.equal(controls.chat.draft, "");
      assert.deepEqual(socket.sent, []);
      await controller.connect(code);
      const fresh = sockets.at(-1);
      fresh.onmessage(state("guest"));
      assert.equal(controller.currentState.status, "connected");
      socket.onmessage(chat(99, "host"));
      socket.onmessage(chatError("rate_limited"));
      assert.deepEqual(controller.currentChat, {
        messages: [],
        peerMuted: false,
      });
      fresh.onmessage(chat(2, "host"));
      fresh.onmessage(chat(2, "host"));
      assert.deepEqual(controller.currentChat.messages, [
        { id: 2, sender: "host", text: "Hi" },
      ]);
      assert.equal(controls.chat.messages.length, 1);
      controller.leave();
    },
  );

  await t.test(
    "invalid rosters close the connection before rendering",
    async () => {
      for (const invalid of [
        state("guest", [host, guestPlayer], 2, "unknown"),
        state("guest", [host, guestPlayer], 2, "playing"),
        state("guest", [host]),
        state("guest", [host], 2),
        state("guest", [guestPlayer, host]),
        state("guest", [host, host]),
        state("guest", [host, null]),
        state("guest", [host, { ...guestPlayer, username: "x" }]),
        state("guest", [host, { ...guestPlayer, avatarId: 29 }]),
        state("guest", [host, { ...guestPlayer, ready: "false" }]),
        state("guest", [host, { ...guestPlayer, ready: undefined }]),
      ]) {
        await controller.connect(code);
        const socket = sockets.at(-1);
        socket.onmessage(invalid);
        assert.equal(socket.closeCode, 4002);
        socket.onclose({ code: 4002 });
        assert.deepEqual(avatars(), []);
      }
    },
  );

  await t.test(
    "a session refresh cannot reserve the seat under a different account",
    async () => {
      const { authService } = await vite.ssrLoadModule(
        "/src/services/AuthService.ts",
      );
      const session = (id) =>
        Response.json({
          success: true,
          user: { id, email: id + "@example.test" },
        });
      fetch.mock.mockImplementationOnce(async () => session("first"));
      await authService.restoreSession();
      const calls = fetch.mock.callCount();
      const updates = [];
      EventBus.once(EventKeys.AUTH_STATE_CHANGED, (state) =>
        updates.push(state.user.id),
      );
      fetch.mock.mockImplementationOnce(
        async () => new Response(null, { status: 401 }),
      );
      fetch.mock.mockImplementationOnce(
        async () => session("second"),
        calls + 1,
      );
      await controller.connect(code);
      assert.equal(fetch.mock.callCount(), calls + 2);
      assert.deepEqual(updates, ["second"]);
      assert.match(feedback.text, /Account changed/);
    },
  );

  await t.test(
    "a late reservation and an old close cannot replace a retry",
    async () => {
      fetch.mock.mockImplementationOnce(async () => {
        throw new TypeError("Failed to fetch");
      });
      await controller.connect();
      assert.match(feedback.text, /Try again/);
      assert.equal(pageListeners(), 0);
      const before = sockets.length;
      const late = controller.connect(code);
      controller.leave();
      assert.equal(feedback.text, "");
      await late;
      assert.equal(sockets.length, before);
      assert.equal(pageListeners(), 0);

      await controller.connect(code);
      const stale = sockets.at(-1);
      stale.onmessage(state("guest"));
      stale.onclose({ code: 1006, reason: "" });
      assert.equal(feedback.text, "Connection lost. Please rejoin.");
      assert.equal(pageListeners(), 0);

      fetch.mock.mockImplementationOnce(async () => grant("host"));
      await controller.connect();
      assert.equal(controller.currentState.status, "connecting");
      const active = sockets.at(-1);
      active.onmessage(state("host", [host]));
      assert.ok(labels().includes("HOST (You)"));
      assert.ok(labels().includes("Waiting for a friend..."));
      active.onmessage(state("host"));
      assert.deepEqual(avatars(), ["avatar_01", "avatar_28"]);
      assert.ok(!labels().includes("Waiting for a friend..."));
      active.onmessage(state("host", [host]));
      assert.deepEqual(avatars(), ["avatar_01"]);
      assert.ok(!labels().includes("Bob"));
      assert.ok(labels().includes("Waiting for a friend..."));
      stale.onclose({ code: 1000, reason: "left" });
      stale.onmessage(state("guest"));
      assert.equal(controller.currentState.room.role, "host");
      assert.equal(pageListeners(), 1);
      scene.events.emit("shutdown");
      assert.equal(active.closed, true);
      assert.equal(controller.currentState.status, "idle");
      assert.equal(pageListeners(), 0);
    },
  );

  await t.test(
    "reopening the lobby does not accumulate listeners",
    async () => {
      const changed = EventKeys.MULTIPLAYER_STATE_CHANGED;
      const baseline = EventBus.listenerCount(changed);
      const chatChanged = EventKeys.MULTIPLAYER_CHAT_CHANGED;
      const chatBaseline = EventBus.listenerCount(chatChanged);
      for (let i = 0; i < 3; i++) {
        delete controls.REMOVE;
        scene.create();
        await controller.connect(code);
        const socket = sockets.at(-1);
        socket.onmessage(state("guest"));
        assert.equal(EventBus.listenerCount(changed), baseline + 2);
        assert.equal(controls.chat.listenerCount("toggleMute"), 1);
        assert.equal(EventBus.listenerCount(chatChanged), chatBaseline + 1);
        assert.equal(scene.scale.listenerCount("resize"), 1);
        assert.equal(scene.input.keyboard.listenerCount("keydown-ESC"), 1);
        assert.equal(pageListeners(), 1);
        scene.events.emit("shutdown");
        assert.equal(EventBus.listenerCount(changed), baseline);
        assert.equal(controls.chat.listenerCount("toggleMute"), 0);
        assert.equal(EventBus.listenerCount(chatChanged), chatBaseline);
        assert.equal(scene.scale.listenerCount("resize"), 0);
        assert.equal(scene.input.keyboard.listenerCount("keydown-ESC"), 0);
        assert.equal(pageListeners(), 0);
        assert.equal(controller.currentState.status, "idle");
        assert.deepEqual(socket.sent, [{ type: "room.leave" }]);
        assert.equal(socket.closeCalls, 1);
      }
    },
  );

  const ready = [host, guestPlayer].map((p) => ({ ...p, ready: true }));
  await t.test(
    "no safe pair releases the room without a Start request",
    async (t) => {
      const { TerrainSampler } = await vite.ssrLoadModule(
        "/src/world/TerrainSampler.ts",
      );
      t.mock.method(TerrainSampler.prototype, "findSafeSpawns", () => null);
      fetch.mock.mockImplementationOnce(async () => grant("host"));
      await controller.connect();
      const socket = sockets.at(-1);
      socket.onmessage(state("host", ready));
      assert.equal(controller.startGame(), false);
      assert.match(
        controller.currentState.message,
        /No safe starting positions/,
      );
      assert.deepEqual(socket.sent, [{ type: "room.leave" }]);
      assert.equal(socket.closed, true);
    },
  );

  await t.test("a start cannot change the lobby seed", async () => {
    await controller.connect(code);
    const socket = sockets.at(-1);
    socket.onmessage(state("guest", ready));
    socket.onmessage(state("guest", ready, 2, "loading", 1));
    assert.equal(socket.closeCode, 4002);
    socket.onclose({ code: 4002 });
  });

  await t.test(
    "closing the lobby cancels a reservation before scene shutdown",
    async () => {
      scene.scene = { resume() {}, stop() {} };
      delete controls.REMOVE;
      scene.create();
      const before = sockets.length;
      const pending = controller.connect(code);
      controls[""].emit("click");
      await pending;
      assert.equal(sockets.length, before);
      assert.equal(controller.currentState.status, "idle");
      assert.equal(pageListeners(), 0);
      scene.events.emit("shutdown");
    },
  );

  await t.test(
    "closing the lobby wins over a late start in the same frame",
    async () => {
      const transitions = [];
      scene.scene = {
        resume: (key) => transitions.push(key),
        stop: () => {},
        start: (key) => transitions.push(key),
      };
      delete controls.REMOVE;
      scene.create();
      await controller.connect(code);
      const socket = sockets.at(-1);
      socket.onmessage(state("guest", ready));
      controls[""].emit("click");
      socket.onmessage(state("guest", ready, 2, "loading"));
      scene.events.emit("shutdown");
      assert.deepEqual(transitions, ["MAIN_MENU"]);
      assert.equal(socket.closed, true);
    },
  );

  for (const role of ["host", "guest"]) {
    await t.test(
      `${role} enters gameplay once on confirmation and keeps the socket`,
      async () => {
        const transitions = [];
        scene.scene = {
          stop: (key) => transitions.push(["stop", key]),
          start: (key, data) => transitions.push(["start", key, data]),
        };
        delete controls.REMOVE;
        scene.create();
        fetch.mock.mockImplementationOnce(async () => grant(role));
        await controller.connect(role === "host" ? undefined : code);
        const socket = sockets.at(-1);
        socket.onmessage(state(role, ready));
        const start = controls["START GAME"];
        if (role === "guest") {
          assert.equal(start.visible, false);
          assert.equal(start.disabled, true);
          assert.equal(controller.startGame(), false);
          assert.ok(labels().includes("Waiting for host to start..."));
          assert.deepEqual(socket.sent, []);
        } else {
          controls.REMOVE.emit("click");
          assert.equal(controls.REMOVE.label, "CONFIRM?");
          start.emit("click");
          assert.equal(removalTimeout, undefined);
          assert.equal(controller.removeGuest(guestSeatId), false);
          start.emit("click");
          assert.deepEqual(socket.sent, [{ type: "room.start", spawns }]);
          assert.equal(start.disabled, true);
          assert.equal(controller.setReady(false), false);
          socket.onmessage(state(role, [ready[0], guestPlayer]));
          assert.equal(start.disabled, true);
          socket.onmessage(state(role, ready));
          assert.equal(start.disabled, false);
          start.emit("click");
          assert.equal(socket.sent.length, 2);
        }
        socket.onmessage(chat(1));
        assert.equal(
          controls.chat.messages[0].sender,
          role === "host" ? "Guest" : "You",
        );
        assert.equal(controller.canStartGame, false);
        assert.deepEqual(transitions, []);
        controls.chat.emit("toggleMute");
        assert.equal(controller.acknowledgeWorldReady(runId), false);
        socket.onmessage(state(role, ready, 2, "loading"));
        socket.onmessage(state(role, ready, 2, "loading"));
        assert.deepEqual(transitions, [
          ["stop", "MAIN_MENU"],
          [
            "start",
            "GAME",
            {
              mapType: "infinite",
              seed: 0,
              roomId: "room",
              runId,
              role,
              spawns: {
                host: { ...spawns.host, x: -160, y: -160 },
                guest: { ...spawns.guest, x: -96, y: -160 },
              },
            },
          ],
        ]);
        scene.events.emit("shutdown");
        assert.equal(controller.currentState.room.phase, "loading");
        assert.equal(controller.localWorldReady, false);
        assert.equal(
          controller.acknowledgeWorldReady(crypto.randomUUID()),
          false,
        );
        const { GameScene } = await vite.ssrLoadModule(
          "/src/scenes/GameScene.ts",
        );
        const active = new GameScene();
        active.init(transitions[1][2]);
        let frames = 0;
        let resumes = 0;
        const input = {
          explorationInput: {},
          resetInputs: t.mock.fn(),
          destroy: t.mock.fn(),
        };
        active.playerController = input;
        const pair = transitions[1][2].spawns;
        active.createKnight = (center, controls, _terrainAt, prefix) => ({
          body: { center },
          controls,
          prefix,
          setActive(value) {
            this.active = value;
          },
          active: false,
        });
        active.add = {
          ellipse: () => ({
            setDepth() {
              return this;
            },
          }),
          sprite: (x, y, key) => ({
            x,
            y,
            key,
            setScale() {
              return this;
            },
            setDepth() {
              return this;
            },
            play() {
              return this;
            },
          }),
        };
        const follow = active.createExplorers(pair, () => 1);
        if (role === "host") {
          const { NEUTRAL_INPUT } = await vite.ssrLoadModule(
            "/src/entities/player/PlayerController.ts",
          );
          assert.equal(follow, active.player);
          assert.equal(active.player.controls, input.explorationInput);
          assert.notEqual(
            active.guests.get("guest").player.controls,
            NEUTRAL_INPUT,
          );
          assert.deepEqual(
            active.guests.get("guest").player.controls.getMovementDirection(),
            { x: 0, y: 0 },
          );
          assert.equal(active.player.prefix, "warrior");
          assert.equal(active.guests.get("guest").player.prefix, "warrior-red");
          assert.equal(
            active.guests.get("guest").player.body.center,
            pair.guest,
          );
          assert.equal(active.replicas.size, 0);
        } else {
          assert.equal(follow, active.replicas.get("guest").sprite);
          assert.equal(active.replicas.get("host").sprite.key, "warrior-idle");
          assert.equal(
            active.replicas.get("guest").sprite.key,
            "warrior-red-idle",
          );
          assert.equal(active.player, undefined);
          assert.equal(active.guests.size, 0);
        }
        active.world = {
          update(_time, x, y) {
            assert.deepEqual([x, y], [pair[role].x, pair[role].y]);
            frames++;
          },
          areSpawnChunksReady: () => frames >= 2,
          destroy() {},
        };
        active.physics = {
          resume() {
            resumes++;
          },
        };
        active.update(0);
        assert.equal(controller.localWorldReady, false);
        active.update(16);
        active.update(32);
        assert.equal(frames, 3);
        assert.equal(controller.localWorldReady, true);
        socket.onmessage(state(role, ready, 2, "loading"));
        active.handleRoomState(controller.currentState);
        if (role === "host") {
          assert.equal(active.player.active, false);
          assert.equal(active.guests.get("guest").player.active, false);
        }
        assert.equal(resumes, 0);
        assert.equal(controller.acknowledgeWorldReady(runId), false);
        assert.deepEqual(
          socket.sent.filter((m) => m.type === "world.ready"),
          [{ type: "world.ready", runId }],
        );
        socket.onmessage(state(role, ready, 2, "playing"));
        assert.equal(controller.currentState.room.phase, "playing");
        active.handleRoomState(controller.currentState);
        active.handleRoomState(controller.currentState);
        if (role === "host") {
          assert.equal(active.player.active, true);
          assert.equal(active.guests.get("guest").player.active, true);
        }
        assert.equal(resumes, 1);
        assert.equal(input.resetInputs.mock.callCount(), 1);
        assert.equal(controller.acknowledgeWorldReady(runId), false);
        assert.equal(controller.currentState.room.runId, runId);
        assert.equal(controller.canRemoveGuest, false);
        assert.equal(controller.currentChat.messages.length, 1);
        assert.equal(controls.chat.listenerCount("send"), 0);
        const listeners = EventBus.listenerCount(
          EventKeys.MULTIPLAYER_CHAT_CHANGED,
        );
        const hud = new ChatPanel(scene, 0, 0, { messages: [] });
        const chatController = new RoomChatController(hud);
        assert.equal(hud.messages[0].id, 1);
        assert.equal(hud.peerMuted, true);
        assert.equal(hud.canMute, true);
        const sent = socket.sent.length;
        hud.emit("send", "Hi");
        assert.equal(socket.sent.length, sent + 1);
        assert.equal(socket.sent.at(-1).type, "chat.send");
        assert.equal(hud.messages.length, 1);
        socket.onmessage(chat(2, role));
        assert.equal(hud.messages[1].sender, "You");
        socket.onmessage(chat(3, role === "host" ? "guest" : "host"));
        assert.equal(hud.messages.length, 2);
        chatController.destroy();
        assert.equal(hud.listenerCount("send"), 0);
        assert.equal(hud.listenerCount("toggleMute"), 0);
        assert.equal(
          EventBus.listenerCount(EventKeys.MULTIPLAYER_CHAT_CHANGED),
          listeners,
        );
        assert.deepEqual(
          controller.currentChat.messages.map((m) => m.id),
          [1, 2],
        );
        assert.equal(controller.startGame(), false);
        assert.equal(controller.setReady(false), false);
        assert.ok(!socket.closed);
        assert.equal(pageListeners(), 1);
        const stale = new GameScene();
        stale.init({ roomId: "room", runId: crypto.randomUUID() });
        stale.shutdown();
        assert.ok(!socket.closed);
        active.shutdown();
        assert.equal(input.destroy.mock.callCount(), 1);
        assert.equal(active.player, undefined);
        assert.equal(active.guests.size, 0);
        assert.equal(active.replicas.size, 0);
        assert.equal(controller.localWorldReady, false);
        assert.equal(socket.closed, true);
        assert.equal(pageListeners(), 0);
      },
    );
  }
});
