import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

async function loadRoomService(t) {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
  });
  t.after(() => vite.close());
  return vite.ssrLoadModule("/src/services/RoomService.ts");
}

test("only Create can omit the invite code, and Join sends a normalized code", async (t) => {
  const { openRoom, INVITE_CODE_PATTERN } = await loadRoomService(t);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([url, JSON.parse(options.body)]);
    return Response.json(
      { success: false, message: "Offline" },
      { status: 503 },
    );
  });

  for (const code of ["", "ABCD234", "ABCD23456", "A0I1O345", "ABC 2345"]) {
    assert.equal(INVITE_CODE_PATTERN.test(code), false);
    await assert.rejects(openRoom(code, {}), /eight-character/);
  }
  assert.equal(requests.length, 0);
  assert.equal(INVITE_CODE_PATTERN.test("ABCD2345"), true);
  await assert.rejects(openRoom("  abcd2345  ", {}), /Offline/);
  await assert.rejects(openRoom(undefined, {}), /Offline/);
  assert.deepEqual(requests, [
    ["/api/rooms/join", { code: "ABCD2345" }],
    ["/api/rooms/create", {}],
  ]);
});

test("room sockets validate membership and chat messages", async (t) => {
  const { openRoom } = await loadRoomService(t);
  globalThis.location = { origin: "http://localhost:8888" };
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => {
    delete globalThis.location;
    delete globalThis.window;
  });
  const roomId = "room";
  const role = "host";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      success: true,
      role,
      roomId,
      code: "ABCD2345",
      ticket: crypto.randomUUID(),
      socketUrl: "ws://127.0.0.1/socket/" + "a".repeat(64),
    }),
  );
  let socket;
  t.mock.method(globalThis, "WebSocket", function () {
    socket = {
      readyState: WebSocket.OPEN,
      sent: [],
      send(data) {
        this.sent.push(JSON.parse(data));
      },
      close(code) {
        this.closeCode = code;
        this.readyState = WebSocket.CLOSING;
      },
    };
    return socket;
  });
  const receive = (frame) => socket.onmessage({ data: JSON.stringify(frame) });
  const state = {
    type: "room.state",
    protocolVersion: 6,
    generatorVersion: 1,
    guestSeatIds: [crypto.randomUUID()],
    roomId,
    role,
    seed: 0,
    phase: "lobby",
    players: 2,
    roster: [
      { role, username: "Alice", avatarId: 1, ready: false },
      { role: "guest", username: "Bob", avatarId: 2, ready: false },
    ],
  };
  const loading = {
    ...state,
    phase: "loading",
    spawns: { host: { tx: -3, ty: -3 }, guest: { tx: -2, ty: -3 } },
    runId: crypto.randomUUID(),
    guestSeatIds: undefined,
    roster: state.roster.map((p) => ({ ...p, ready: true })),
  };
  const playing = { ...loading, phase: "playing" };
  const host = { id: 1, sender: "host", text: "Hello!" };
  const guest = { id: 2, sender: "guest", text: "🌳".repeat(200) };

  await t.test(
    "incompatible versions never reach the lobby or gameplay",
    async () => {
      for (const fields of [
        { protocolVersion: 5 },
        { protocolVersion: "6" },
        { protocolVersion: undefined },
        { generatorVersion: 2 },
        { generatorVersion: "1" },
        { generatorVersion: undefined },
      ]) {
        const updates = [];
        await openRoom(undefined, {
          state: (value) => updates.push(value),
          closed: (message) =>
            assert.match(message, /Unsupported game version/),
        });
        socket.onopen();
        receive({ ...state, ...fields });
        assert.equal(socket.closeCode, 4406);
        socket.onclose({ code: socket.closeCode });
        assert.deepEqual(updates, []);
      }
    },
  );

  await t.test(
    "a valid lobby cannot start with a different generator",
    async () => {
      const updates = [];
      const room = await openRoom(undefined, {
        state: (value) => updates.push(value),
        closed: assert.fail,
      });
      socket.onopen();
      receive(state);
      assert.equal(updates[0].protocolVersion, 6);
      assert.equal(updates[0].generatorVersion, 1);
      receive({ ...loading, generatorVersion: 2 });
      assert.equal(socket.closeCode, 4406);
      assert.equal(updates.length, 1);
      room.leave();
    },
  );

  await t.test(
    "both roles must match the seed before publishing a spawn pair",
    async () => {
      const { host, guest } = loading.spawns;
      for (const frame of [
        { ...state, spawns: loading.spawns },
        { ...loading, spawns: undefined },
        { ...loading, spawns: { host } },
        { ...loading, spawns: { host: guest, guest: host } },
        { ...loading, spawns: { host, guest: { tx: -3, ty: -2 } } },
        { ...loading, spawns: { host, guest: { tx: "-2", ty: -3 } } },
      ]) {
        const room = await openRoom(undefined, {
          state: (update) => assert.equal(update.phase, "lobby"),
          closed: assert.fail,
        });
        receive(state);
        receive(frame);
        assert.equal(socket.closeCode, 4002);
        room.leave();
      }
    },
  );

  await t.test("rejects misplaced, missing and malformed run IDs", async () => {
    for (const frame of [
      { ...state, runId: loading.runId },
      { ...loading, runId: undefined },
      { ...loading, runId: "invalid" },
      { ...loading, runId: [loading.runId] },
    ]) {
      const room = await openRoom(undefined, {
        state: (update) => assert.equal(update.phase, "lobby"),
        closed: assert.fail,
      });
      receive(state);
      receive(frame);
      assert.equal(socket.closeCode, 4002);
      room.leave();
    }
  });

  await t.test(
    "world.ready only sends for the active loading run",
    async () => {
      const room = await openRoom(undefined, {
        state() {},
        closed: assert.fail,
      });
      receive(state);
      assert.equal(room.worldReady(loading.runId), false);
      receive(loading);
      receive(loading);
      assert.equal(room.setReady(false), false);
      assert.equal(room.startGame(loading.spawns), false);
      assert.equal(room.worldReady(crypto.randomUUID()), false);
      assert.equal(room.worldReady(loading.runId), true);
      receive(playing);
      assert.equal(room.worldReady(loading.runId), false);
      assert.deepEqual(socket.sent, [
        { type: "world.ready", runId: loading.runId },
      ]);
      room.leave();
    },
  );

  await t.test(
    "loading requires a lobby, both players and unchanged run data",
    async () => {
      for (const frames of [
        [loading],
        [state, playing],
        [state, { ...loading, roster: state.roster }],
        [state, { ...loading, guestSeatIds: state.guestSeatIds }],
        [state, loading, state],
        [state, loading, { ...playing, runId: crypto.randomUUID() }],
        [state, loading, { ...playing, seed: 1 }],
        [state, loading, { ...playing, spawns: undefined }],
      ]) {
        const room = await openRoom(undefined, {
          state() {},
          closed: assert.fail,
        });
        for (const frame of frames) {
          assert.equal(socket.closeCode, undefined);
          receive(frame);
        }
        assert.equal(socket.closeCode, 4002);
        room.leave();
      }
    },
  );

  await t.test("loading timeout explains how to retry", async () => {
    let reason;
    await openRoom(undefined, {
      state() {},
      closed: (message) => {
        reason = message;
      },
    });
    receive(state);
    receive(loading);
    socket.onclose({ code: 4410, reason: "loading_timeout" });
    assert.match(reason, /timed out.*new room/i);
  });

  await t.test(
    "a playing socket cannot change runs or return to the lobby",
    async () => {
      for (const invalid of [
        { ...playing, runId: crypto.randomUUID() },
        {
          ...playing,
          spawns: { ...playing.spawns, guest: playing.spawns.host },
        },
        state,
        loading,
      ]) {
        const ids = [];
        const room = await openRoom(undefined, {
          state: (frame) => ids.push(frame.runId),
          closed: assert.fail,
        });
        receive(state);
        receive(loading);
        receive(playing);
        receive(playing);
        assert.equal(socket.closeCode, undefined);
        receive(invalid);
        assert.equal(socket.closeCode, 4002);
        assert.deepEqual(ids, [
          undefined,
          loading.runId,
          playing.runId,
          playing.runId,
        ]);
        room.leave();
      }
    },
  );

  await t.test(
    "removeGuest targets the current host-only seat while connected",
    async () => {
      const updates = [];
      const room = await openRoom(undefined, {
        state: (value) => updates.push(value),
        closed: assert.fail,
      });
      const [guestSeatId] = state.guestSeatIds;
      socket.onopen();
      assert.equal(room.removeGuest(guestSeatId), false);
      receive(state);
      assert.equal(updates.at(-1).guestSeatIds[0], guestSeatId);
      assert.equal(room.removeGuest(crypto.randomUUID()), false);
      assert.equal(room.removeGuest(guestSeatId), true);
      receive({
        ...state,
        players: 1,
        roster: [state.roster[0]],
        guestSeatIds: undefined,
      });
      assert.equal(room.removeGuest(guestSeatId), false);
      const nextId = crypto.randomUUID();
      receive({ ...state, guestSeatIds: [nextId] });
      assert.equal(room.removeGuest(guestSeatId), false);
      socket.readyState = WebSocket.CLOSING;
      assert.equal(room.removeGuest(nextId), false);
      assert.deepEqual(socket.sent.slice(1), [
        { type: "room.remove_guest", guestSeatId },
      ]);
      room.leave();
    },
  );

  await t.test("rejects malformed or misplaced guest seat IDs", async () => {
    for (const fields of [
      { guestSeatIds: "invalid" },
      { guestSeatIds: [state.guestSeatIds] },
      { players: 1, roster: [state.roster[0]] },
      { ...playing, guestSeatIds: state.guestSeatIds },
    ]) {
      const room = await openRoom(undefined, {
        state: assert.fail,
        closed: assert.fail,
      });
      receive({ ...state, ...fields });
      assert.equal(socket.closeCode, 4002);
      room.leave();
    }
  });

  await t.test(
    "only valid sends advance the ID and each socket starts at one",
    async () => {
      for (let i = 0; i < 2; i++) {
        const room = await openRoom(undefined, {
          state() {},
          closed: assert.fail,
        });
        socket.onopen();
        assert.equal(room.send("Hi"), false);
        receive(state);
        assert.equal(room.send("   "), false);
        assert.equal(room.send(" Hi "), true);
        assert.equal(room.send(guest.text + "!"), false);
        assert.equal(room.send("Hi"), true);
        assert.deepEqual(socket.sent.slice(1), [
          { type: "chat.send", clientMessageId: 1, text: "Hi" },
          { type: "chat.send", clientMessageId: 2, text: "Hi" },
        ]);
        room.leave();
      }
    },
  );

  await t.test(
    "known chat errors are recoverable on the same socket",
    async () => {
      const errors = [];
      const room = await openRoom(undefined, {
        state() {},
        chat: assert.fail,
        chatError: (code) => errors.push(code),
        closed: assert.fail,
      });
      socket.onopen();
      receive(state);
      receive({ type: "chat.error", code: "invalid_message" });
      receive({ type: "chat.error", code: "rate_limited" });
      assert.deepEqual(errors, ["invalid_message", "rate_limited"]);
      assert.equal(room.send("Hi"), true);
      assert.equal(socket.closeCode, undefined);
      room.leave();
    },
  );

  await t.test(
    "unexpected chat errors and malformed frames close the socket",
    async () => {
      for (const [authenticated, frame] of [
        [false, { type: "chat.error", code: "rate_limited" }],
        [true, { type: "chat.error", code: "unknown" }],
        [true, null],
        [true, "a".repeat(2049)],
      ]) {
        const room = await openRoom(undefined, {
          state() {},
          chatError: assert.fail,
          closed: assert.fail,
        });
        socket.onopen();
        if (authenticated) receive(state);
        receive(frame);
        assert.equal(socket.closeCode, 4002);
        room.leave();
      }
    },
  );

  await t.test(
    "both senders keep their server IDs and up to 200 code points",
    async () => {
      const received = [];
      const room = await openRoom(undefined, {
        state() {},
        chat: (message) => received.push(message),
        closed: assert.fail,
      });
      socket.onopen();
      receive(state);
      for (const message of [host, guest])
        receive({ type: "chat.message", ...message });
      assert.deepEqual(received, [host, guest]);
      assert.equal(socket.closeCode, undefined);
      room.leave();
    },
  );

  for (const [name, fields] of [
    ["no authenticated room", null],
    ["missing ID", { id: undefined }],
    ["zero ID", { id: 0 }],
    ["negative ID", { id: -1 }],
    ["fractional ID", { id: 1.5 }],
    ["unsafe ID", { id: Number.MAX_SAFE_INTEGER + 1 }],
    ["unknown sender", { sender: "observer" }],
    ["non-string text", { text: 42 }],
    ["empty text", { text: "" }],
    ["whitespace only", { text: " \t\n " }],
    ["201 code points", { text: guest.text + "!" }],
  ]) {
    await t.test("rejects chat with " + name, async () => {
      const room = await openRoom(undefined, {
        state() {},
        chat: assert.fail,
        closed: assert.fail,
      });
      socket.onopen();
      if (fields) receive(state);
      receive({ type: "chat.message", ...host, ...fields });
      assert.equal(socket.closeCode, 4002);
      room.leave();
    });
  }
});
