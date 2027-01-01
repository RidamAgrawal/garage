import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { startLocal } from "./local.mjs";

async function checkQueue(client) {
  client.send({ type: "ping" });
  assert.deepEqual(await client.next(), { type: "pong" });
}

test("Private multiplayer rooms", { timeout: 30_000 }, async (t) => {
  const { connect, stop } = startLocal();
  t.after(stop);
  const host = await connect("Alice");
  const initial = await host.next();
  const { code, roomId, seed } = initial;
  await t.test("Create a private room with a separate code and seed", () => {
    assert.equal(initial.type, "room.state");
    assert.equal(initial.protocolVersion, 6);
    assert.equal(initial.generatorVersion, 1);
    assert.equal(initial.phase, "lobby");
    assert.equal(initial.role, "host");
    assert.equal(initial.players, 1);
    assert.deepEqual(initial.roster, [
      { role: "host", username: "Alice", avatarId: 1, ready: false },
    ]);
    assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
    assert.match(roomId, /^[a-f0-9-]{36}$/);
    assert.ok(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 31);
    assert.ok(initial.expiresAt > Date.now());
  });

  await t.test(
    "Reject a second host tab and invalid invite codes",
    async () => {
      assert.deepEqual(await connect("Alice", code), {
        status: 409,
        error: "already_joined",
      });
      assert.equal((await connect("Bob", "bad")).status, 400);
      const unknown = (code[0] === "A" ? "B" : "A") + code.slice(1);
      assert.equal((await connect("Bob", unknown)).status, 404);
    },
  );

  let guest;
  await t.test(
    "Duplicate guest reservations cannot occupy multiple seats",
    async () => {
      const accounts = ["Bob", "Bob"];
      const results = await Promise.all(
        accounts.map((id) => connect(id, code.toLowerCase())),
      );
      const winner = results.findIndex((result) => result.socket);
      assert.notEqual(winner, -1);
      guest = results[winner];
      assert.deepEqual(results[1 - winner], {
        status: 409,
        error: "already_joined",
      });
      assert.equal(
        (await connect(accounts[winner], code)).error,
        "already_joined",
      );
      const roster = [
        ...initial.roster,
        {
          role: "guest",
          username: accounts[winner],
          avatarId: 1,
          ready: false,
        },
      ];
      assert.deepEqual(await guest.next(), {
        type: "room.state",
        protocolVersion: 6,
        generatorVersion: 1,
        phase: "lobby",
        role: "guest",
        roomId,
        seed,
        players: 2,
        roster,
      });
      const {
        guestSeatIds: [guestSeatId],
        ...hostState
      } = await host.next();
      assert.equal(guestSeatId.length, 36);
      assert.deepEqual(hostState, { ...initial, players: 2, roster });
    },
  );

  await t.test(
    "Exchange messages only within the room and ignore forged senders",
    async () => {
      const outsider = await connect("Dana");
      assert.notEqual((await outsider.next()).roomId, roomId);
      for (const text of [" ", "X".repeat(201)]) {
        guest.send({ type: "chat.send", clientMessageId: 1, text });
        assert.deepEqual(await guest.next(), {
          type: "chat.error",
          code: "invalid_message",
        });
      }
      for (const [sender, client, text, id] of [
        ["host", host, "Hello!", 1],
        ["guest", guest, "Hi!", 2],
      ]) {
        client.send({
          type: "chat.send",
          clientMessageId: 1,
          sender: "host",
          text,
        });
        const message = { type: "chat.message", sender, text, id };
        assert.deepEqual(await guest.next(), message);
        assert.deepEqual(await host.next(), message);
      }
      outsider.send({
        type: "chat.send",
        clientMessageId: 1,
        text: "Separate room",
      });
      assert.equal((await outsider.next()).text, "Separate room");
      outsider.socket.close();
    },
  );

  await t.test("Guest leave and disconnect each release the seat", async () => {
    guest.send({ type: "room.leave" });
    assert.deepEqual(await host.next(), initial);
    const replacement = await connect("Eve", code);
    assert.equal((await replacement.next()).seed, seed);
    assert.equal((await host.next()).players, 2);
    replacement.socket.close();
    assert.deepEqual(await host.next(), initial);
  });

  await t.test("A malformed message disconnects only its sender", async () => {
    const broken = await connect("Eve", code);
    await broken.next();
    assert.equal((await host.next()).players, 2);
    const closed = once(broken.socket, "close");
    broken.socket.send("{");
    assert.equal((await closed)[0].code, 1007);
    assert.deepEqual(await host.next(), initial);
  });

  await t.test("Host leave closes both the room and its invite", async () => {
    const last = await connect("Frank", code);
    await last.next();
    const closed = once(last.socket, "close");
    host.send({ type: "room.leave" });
    assert.equal((await closed)[0].reason, "host_left");
    assert.equal((await connect("Eve", code)).status, 404);
  });

  await t.test(
    "Host disconnect removes the guest and invalidates the code",
    async () => {
      const owner = await connect("Alice");
      const fresh = await owner.next();
      const visitor = await connect("Bob", fresh.code);
      await visitor.next();
      const closed = once(visitor.socket, "close");
      owner.socket.close();
      assert.equal((await closed)[0].reason, "host_left");
      assert.equal((await connect("Eve", fresh.code)).status, 404);
    },
  );
});

test(
  "Invalid chat IDs do not advance the room sequence or consume the chat allowance",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    await host.next();
    for (const clientMessageId of [
      undefined,
      0,
      -1,
      1.5,
      "1",
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      host.send({ type: "chat.send", clientMessageId, text: "Hi" });
      assert.deepEqual(await host.next(), {
        type: "chat.error",
        code: "invalid_message",
      });
    }
    host.send({ type: "chat.send", clientMessageId: 1, text: " Hi " });
    assert.deepEqual(await host.next(), {
      type: "chat.message",
      id: 1,
      sender: "host",
      text: "Hi",
    });
    host.socket.close();
  },
);

test(
  "Chat ignores repeated IDs, limits each seat to five messages and recovers after ten seconds",
  { timeout: 30_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const { code } = await host.next();
    const guest = await connect("Bob", code);
    await host.next();
    await guest.next();
    const send = (client, clientMessageId, text = "Hi") =>
      client.send({ type: "chat.send", clientMessageId, text });
    async function checkBoth(id, sender) {
      const expected = { type: "chat.message", id, sender, text: "Hi" };
      assert.deepEqual(await host.next(), expected);
      assert.deepEqual(await guest.next(), expected);
    }
    for (let id = 1; id <= 5; id++) {
      send(host, id);
      await checkBoth(id, "host");
      if (id === 2) {
        send(host, 2, "Duplicate");
        send(host, 1, "Stale");
      }
    }
    send(host, 6);
    assert.deepEqual(await host.next(), {
      type: "chat.error",
      code: "rate_limited",
    });
    send(guest, 1);
    await checkBoth(6, "guest");
    host.send({ type: "ping" });
    assert.deepEqual(await host.next(), { type: "pong" });
    await delay(10_100);
    send(host, 6);
    await checkBoth(7, "host");
    host.socket.close();
  },
);

test(
  "Repeated chat still counts toward the general ten-message socket limit",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    await host.next();
    const message = { type: "chat.send", clientMessageId: 1, text: "Hi" };
    for (let i = 0; i < 9; i++) host.send(message);
    assert.equal((await host.next()).id, 1);
    host.send({ type: "ping" });
    assert.deepEqual(await host.next(), { type: "pong" });
    const closed = once(host.socket, "close");
    host.send(message);
    assert.equal((await closed)[0].code, 4429);
  },
);

test(
  "Readiness belongs to the sending seat and resets on departure",
  { timeout: 15000 },
  async (t) => {
    const { connect, reserve, claim, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const initial = await host.next();
    const grant = await reserve("Bob", initial.code);
    host.send({ type: "room.ready", ready: true });
    host.send({ type: "ping" });
    assert.deepEqual(await host.next(), { type: "pong" });

    const guest = await claim(grant);
    async function checkBoth(expected) {
      const state = await host.next();
      assert.equal(state.type, "room.state");
      assert.deepEqual(
        state.roster.map((p) => p.ready),
        expected,
      );
      assert.deepEqual((await guest.next()).roster, state.roster);
    }
    await checkBoth([false, false]);
    guest.send({ type: "room.ready", ready: "false" });
    assert.deepEqual(await guest.next(), {
      type: "error",
      code: "invalid_message",
    });
    host.send({ type: "room.ready", ready: true, role: "guest" });
    await checkBoth([true, false]);
    host.send({ type: "room.ready", ready: true });
    host.send({ type: "ping" });
    assert.deepEqual(await host.next(), { type: "pong" });
    guest.send({ type: "room.ready", ready: true });
    await checkBoth([true, true]);
    host.send({ type: "room.ready", ready: false });
    await checkBoth([false, true]);
    host.send({ type: "room.ready", ready: true });
    await checkBoth([true, true]);
    guest.socket.close();
    assert.deepEqual(await host.next(), initial);
    const replacement = await connect("Eve", initial.code);
    assert.deepEqual(
      (await replacement.next()).roster.map((p) => p.ready),
      [false, false],
    );
    host.socket.close();
  },
);

test(
  "Incompatible protocol or generator versions release the seat before joining",
  { timeout: 15_000 },
  async (t) => {
    const { connect, reserve, claim, open, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const { code } = await host.next();
    for (const [protocol, generator] of [
      [5, 1],
      [7, 1],
      ["6", 1],
      [6, 2],
      [6, "1"],
    ]) {
      const grant = await reserve("Bob", code);
      assert.deepEqual(await claim(grant, protocol, generator), {
        closeCode: 4406,
        error: "unsupported_version",
      });
    }
    for (const versions of [
      { protocolVersion: 6 },
      { generatorVersion: 1 },
      {},
    ]) {
      const grant = await reserve("Bob", code);
      const legacy = await open(grant);
      const closed = once(legacy.socket, "close");
      legacy.send({ type: "room.auth", ticket: grant.ticket, ...versions });
      assert.equal((await closed)[0].code, 4406);
    }
    await checkQueue(host);
    const retry = await connect("Bob", code);
    assert.equal((await retry.next()).players, 2);
    assert.equal((await host.next()).players, 2);
    const closed = once(retry.socket, "close");
    retry.socket.close(4406, "unsupported_version");
    assert.equal((await closed)[0].code, 4406);
    assert.equal((await host.next()).players, 1);
    host.socket.close();
  },
);

test(
  "Three guest rejoins reset readiness and deliver each state once",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const initial = await host.next();
    let guest = await connect("Bob", initial.code);

    async function checkBoth([hostReady, guestReady]) {
      const roster = [
        { ...initial.roster[0], ready: hostReady },
        { role: "guest", username: "Bob", avatarId: 1, ready: guestReady },
      ];
      const {
        guestSeatIds: [guestSeatId],
        ...hostState
      } = await host.next();
      assert.equal(guestSeatId.length, 36);
      assert.deepEqual(hostState, { ...initial, players: 2, roster });
      assert.deepEqual(await guest.next(), {
        type: "room.state",
        protocolVersion: 6,
        generatorVersion: 1,
        role: "guest",
        phase: "lobby",
        roomId: initial.roomId,
        seed: initial.seed,
        players: 2,
        roster,
      });
    }

    await checkBoth([false, false]);
    for (let i = 0; i < 3; i++) {
      host.send({ type: "room.ready", ready: true });
      await checkBoth([true, false]);
      guest.send({ type: "room.ready", ready: true });
      await checkBoth([true, true]);
      await checkQueue(guest);
      const closed = once(guest.socket, "close");
      guest.send({ type: "room.leave" });
      assert.equal((await closed)[0].reason, "left");
      assert.deepEqual(await host.next(), initial);
      guest = await connect("Bob", initial.code);
      await checkBoth([false, false]);
      await checkQueue(host);
    }
    await checkQueue(guest);
    host.socket.close();
  },
);

test(
  "Only the host can remove the current lobby guest and a stale removal cannot affect a new seat",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const initial = await host.next();
    const guest = await connect("Bob", initial.code);
    const {
      guestSeatIds: [guestSeatId],
    } = await host.next();
    assert.ok(guestSeatId);
    assert.equal("guestSeatIds" in (await guest.next()), false);
    const remove = { type: "room.remove_guest", guestSeatId };
    guest.send({ ...remove, role: "host" });
    guest.send({ type: "ping" });
    assert.deepEqual(await guest.next(), { type: "pong" });
    host.send({ type: remove.type });
    host.send({ ...remove, guestSeatId: crypto.randomUUID() });
    for (const client of [host, guest]) {
      client.send({ type: "room.ready", ready: true });
      const state = await host.next();
      assert.equal(state.guestSeatIds[0], guestSeatId);
      assert.deepEqual((await guest.next()).roster, state.roster);
    }
    const closed = once(guest.socket, "close");
    host.send(remove);
    const [event] = await closed;
    assert.equal(event.code, 4403);
    assert.equal(event.reason, "removed_by_host");
    assert.deepEqual(await host.next(), initial);

    const replacement = await connect("Bob", initial.code);
    const next = await host.next();
    assert.ok(next.guestSeatIds[0]);
    assert.notEqual(next.guestSeatIds[0], guestSeatId);
    assert.deepEqual(
      (await replacement.next()).roster.map((p) => p.ready),
      [false, false],
    );
    host.send(remove);
    host.send({ type: "ping" });
    assert.deepEqual(await host.next(), { type: "pong" });
    replacement.send({ type: "ping" });
    assert.deepEqual(await replacement.next(), { type: "pong" });
    host.socket.close();
  },
);

test(
  "Invalid spawn proposals leave a ready room intact for a corrected Start",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const guest = await connect("Bob", (await host.next()).code);
    await host.next();
    await guest.next();
    host.send({ type: "room.ready", ready: true });
    await host.next();
    await guest.next();
    guest.send({ type: "room.ready", ready: true });
    const readyHost = await host.next();
    const readyGuest = await guest.next();
    const origin = { tx: 0, ty: 0 };
    for (const spawns of [
      undefined,
      { host: origin },
      { host: origin, guest: origin },
      { host: origin, guest: { tx: 1, ty: 1 } },
      { host: { tx: 0.5, ty: 0 }, guest: { tx: 1.5, ty: 0 } },
      { host: origin, guest: { tx: "1", ty: 0 } },
      { host: { tx: 96, ty: 0 }, guest: { tx: 97, ty: 0 } },
      { host: { tx: 0, ty: -97 }, guest: { tx: 0, ty: -96 } },
    ]) {
      host.send({ type: "room.start", spawns });
      assert.deepEqual(await host.next(), readyHost);
      assert.deepEqual(await guest.next(), readyGuest);
    }
    const spawns = { host: { tx: -96, ty: 96 }, guest: { tx: -95, ty: 96 } };
    host.send({
      type: "room.start",
      spawns: { ...spawns, host: { ...spawns.host, x: 999 }, extra: true },
    });
    for (const client of [host, guest]) {
      const state = await client.next();
      assert.equal(state.phase, "loading");
      assert.deepEqual(state.spawns, spawns);
    }
    host.socket.close();
  },
);

test(
  "Only the host can start a fully ready room, once, with a fresh run ID and the original seed",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const initial = await host.next();
    assert.equal("runId" in initial, false);
    assert.equal("spawns" in initial, false);
    const start = {
      type: "room.start",
      spawns: { host: { tx: -3, ty: -1 }, guest: { tx: -3, ty: 0 } },
    };
    host.send(start);
    assert.deepEqual(await host.next(), initial);
    const guest = await connect("Bob", initial.code);
    let guestSeatId;
    const forged = crypto.randomUUID();
    let runId;
    async function checkPhase(phase) {
      for (const client of [host, guest]) {
        const state = await client.next();
        assert.equal(state.phase, phase);
        assert.equal(state.protocolVersion, 6);
        assert.equal(state.generatorVersion, 1);
        assert.equal(state.roomId, initial.roomId);
        assert.equal(state.seed, initial.seed);
        assert.deepEqual(
          state.spawns,
          phase === "lobby" ? undefined : start.spawns,
        );
        if (phase === "lobby") {
          assert.equal("runId" in state, false);
        } else if (client === host && phase === "loading") {
          runId = state.runId;
          assert.match(
            runId,
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          );
          assert.notEqual(runId, initial.roomId);
          assert.notEqual(runId, forged);
        } else {
          assert.equal(state.runId, runId);
        }
        if (client === host && phase === "lobby")
          guestSeatId = state.guestSeatIds[0];
        else assert.equal("guestSeatIds" in state, false);
      }
    }
    await checkPhase("lobby");
    host.send({ type: "room.ready", ready: true });
    await checkPhase("lobby");
    host.send(start);
    await checkPhase("lobby");
    guest.send({ type: "room.ready", ready: true });
    await checkPhase("lobby");
    guest.send({ ...start, role: "host" });
    await checkQueue(guest);
    host.send({ ...start, seed: initial.seed + 1, runId: forged });
    await checkPhase("loading");
    assert.ok(guestSeatId);
    host.send({ type: "room.remove_guest", guestSeatId });
    host.send(start);
    host.send({ type: "room.ready", ready: false });
    assert.equal((await connect("Eve", initial.code)).status, 404);
    const ack = { type: "world.ready", runId };
    guest.send({ ...ack, runId: forged });
    host.send(ack);
    host.send({ ...ack, role: "guest" });
    for (const client of [host, guest]) await checkQueue(client);
    guest.send(ack);
    await checkPhase("playing");
    guest.send(ack);
    await checkQueue(guest);
    const closed = once(host.socket, "close");
    guest.socket.close();
    assert.equal((await closed)[0].reason, "guest_left");
    assert.equal((await connect("Eve", initial.code)).status, 404);

    const nextHost = await connect("Alice");
    const nextGuest = await connect("Bob", (await nextHost.next()).code);
    await nextHost.next();
    await nextGuest.next();
    for (const client of [nextHost, nextGuest]) {
      client.send({ type: "room.ready", ready: true });
      await nextHost.next();
      await nextGuest.next();
    }
    nextHost.send(start);
    const second = await nextHost.next();
    assert.ok(second.runId);
    assert.notEqual(second.runId, runId);
    assert.equal((await nextGuest.next()).runId, second.runId);
    nextHost.socket.close();
  },
);

async function startLoading(connect) {
  const host = await connect("Alice");
  const { code } = await host.next();
  const guest = await connect("Bob", code);
  const clients = [host, guest];
  await host.next();
  await guest.next();
  for (const client of clients) {
    client.send({ type: "room.ready", ready: true });
    await host.next();
    await guest.next();
  }
  host.send({
    type: "room.start",
    spawns: { host: { tx: 0, ty: 0 }, guest: { tx: 1, ty: 0 } },
  });
  const { phase, runId } = await host.next();
  assert.equal(phase, "loading");
  assert.equal((await guest.next()).runId, runId);
  return { clients, code, ack: { type: "world.ready", runId } };
}

test(
  "guest can load first and chat while waiting, playing cancels the deadline",
  { timeout: 15000 },
  async (t) => {
    const { connect, stop } = startLocal({ loadTimeoutMs: 600 });
    t.after(stop);
    const { clients, ack } = await startLoading(connect);
    const [host, guest] = clients;
    guest.send(ack);
    guest.send({ type: "chat.send", clientMessageId: 1, text: "Ready?" });
    for (const client of clients)
      assert.equal((await client.next()).text, "Ready?");
    host.send(ack);
    for (const client of clients)
      assert.equal((await client.next()).phase, "playing");
    await delay(700);
    for (const client of clients) await checkQueue(client);
    host.socket.close();
  },
);

test(
  "loading timeout closes both sockets and invalidates the invite",
  { timeout: 15000 },
  async (t) => {
    const { connect, stop } = startLocal({ loadTimeoutMs: 250 });
    t.after(stop);
    const { clients, code, ack } = await startLoading(connect);
    const closed = clients.map(({ socket }) => once(socket, "close"));
    clients[0].send(ack);
    for (const [event] of await Promise.all(closed)) {
      assert.equal(event.code, 4410);
      assert.equal(event.reason, "loading_timeout");
    }
    assert.equal((await connect("Eve", code)).status, 404);
  },
);

test(
  "either departure during loading closes the room",
  { timeout: 15000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    for (const seat of [0, 1]) {
      const { clients, code } = await startLoading(connect);
      const closed = once(clients[1 - seat].socket, "close");
      clients[seat].send({ type: "room.leave" });
      assert.equal(
        (await closed)[0].reason,
        seat === 0 ? "host_left" : "guest_left",
      );
      assert.equal((await connect("Eve", code)).status, 404);
    }
  },
);

test(
  "Expired invite codes cannot reserve a seat",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal({ expireInvites: true });
    t.after(stop);
    const host = await connect("Alice");
    const { code } = await host.next();
    assert.deepEqual(await connect("Bob", code), {
      status: 404,
      error: "invalid_or_expired",
    });
    host.socket.close();
  },
);

test(
  "Chat messages remain isolated between two active rooms",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);

    const alice = await connect("Alice");
    const roomA = await alice.next();
    const carol = await connect("Carol");
    const roomB = await carol.next();
    assert.notEqual(roomA.roomId, roomB.roomId);
    assert.notEqual(roomA.code, roomB.code);

    const bob = await connect("Bob", roomA.code);
    const dave = await connect("Dave", roomB.code);
    for (const [host, guest, room] of [
      [alice, bob, roomA],
      [carol, dave, roomB],
    ]) {
      for (const client of [host, guest]) {
        const state = await client.next();
        assert.equal(state.type, "room.state");
        assert.equal(state.roomId, room.roomId);
        assert.equal(state.players, 2);
      }
    }

    for (const [client, peer, sender, text] of [
      [alice, bob, "host", "Room A secret"],
      [dave, carol, "guest", "Room B secret"],
    ]) {
      client.send({ type: "chat.send", clientMessageId: 1, text });
      const expected = { type: "chat.message", id: 1, sender, text };
      assert.deepEqual(await client.next(), expected);
      assert.deepEqual(await peer.next(), expected);
      for (const player of [alice, bob, carol, dave]) await checkQueue(player);
    }
    alice.socket.close();
    carol.socket.close();
  },
);

test(
  "A replacement guest receives only new messages in the existing room sequence",
  { timeout: 15_000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const initial = await host.next();
    const guest = await connect("Bob", initial.code);
    const {
      guestSeatIds: [guestSeatId],
    } = await host.next();
    await guest.next();

    const text = "Private conversation";
    host.send({ type: "chat.send", clientMessageId: 1, text });
    const first = { type: "chat.message", id: 1, sender: "host", text };
    assert.deepEqual(await host.next(), first);
    assert.deepEqual(await guest.next(), first);

    const closed = once(guest.socket, "close");
    host.send({ type: "room.remove_guest", guestSeatId });
    assert.equal((await closed)[0].code, 4403);
    assert.deepEqual(await host.next(), initial);

    const eve = await connect("Eve", initial.code);
    assert.equal((await host.next()).roster[1].username, "Eve");
    assert.equal((await eve.next()).roomId, initial.roomId);
    await checkQueue(eve);
    eve.send({ type: "chat.send", clientMessageId: 1, text: "Hello" });
    const next = {
      type: "chat.message",
      id: 2,
      sender: "guest",
      text: "Hello",
    };
    assert.deepEqual(await host.next(), next);
    assert.deepEqual(await eve.next(), next);
    host.socket.close();
  },
);

test(
  "removing a guest preserves other colors and only connected seats enter the run",
  { timeout: 15000 },
  async (t) => {
    const { connect, reserve, open, claim, stop } = startLocal({
      gameOrigin: "http://192.168.1.10:8888",
    });
    t.after(stop);
    const host = await connect("Alice");
    const { code } = await host.next();
    const red = await connect("Bob", code);
    await Promise.all([host.next(), red.next()]);
    const purple = await connect("Cal", code);
    const [lobby] = await Promise.all([host.next(), red.next(), purple.next()]);
    purple.send({ type: "room.ready", ready: true });
    await Promise.all([host.next(), red.next(), purple.next()]);
    const removed = once(red.socket, "close");
    host.send({
      type: "room.remove_guest",
      guestSeatId: lobby.guestSeatIds[0],
    });
    assert.equal((await removed)[0].reason, "removed_by_host");
    const read = () => Promise.all([host.next(), purple.next()]);
    const [after, peer] = await read();
    assert.equal(peer.role, "guest2");
    assert.deepEqual(after.guestSeatIds, [lobby.guestSeatIds[1]]);
    assert.equal(
      after.roster.some((p) => p.ready),
      false,
    );
    const pending = await reserve("Dan", code);
    assert.equal((await open(pending, "http://localhost:8888")).status, 403);
    for (const c of [host, purple]) {
      c.send({ type: "room.ready", ready: true });
      await read();
    }
    host.send({
      type: "room.start",
      spawns: { host: { tx: 0, ty: 0 }, guest2: { tx: 1, ty: 0 } },
    });
    for (const state of await read()) assert.equal(state.phase, "loading");
    assert.equal((await claim(pending)).closeCode, 4401);
  },
);

test(
  "five seats, independent controls, snapshots, chat and disconnect",
  { timeout: 20000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    const { code } = await host.next();
    const clients = [host];
    const roles = ["host", "guest", "guest2", "guest3", "guest4"];
    const readAll = () => Promise.all(clients.map((c) => c.next()));
    for (const name of ["Bob", "Cal", "Dan"]) {
      clients.push(await connect(name, code));
      for (const state of await readAll())
        assert.equal(state.players, clients.length);
    }
    const race = await Promise.all(
      ["Eve", "Fox"].map((name) => connect(name, code)),
    );
    assert.equal(race.filter((c) => c.socket).length, 1);
    assert.equal(race.find((c) => !c.socket).error, "room_full");
    clients.push(race.find((c) => c.socket));
    const lobby = await readAll();
    assert.deepEqual(
      lobby.map((s) => s.role),
      roles,
    );
    assert.equal(new Set(lobby[0].guestSeatIds).size, 4);
    for (const state of lobby.slice(1))
      assert.equal(state.guestSeatIds, undefined);
    for (const client of clients) {
      client.send({ type: "room.ready", ready: true });
      await readAll();
    }
    const spawns = Object.fromEntries(
      roles.map((r, i) => [r, { tx: i - 2, ty: -1 }]),
    );
    host.send({ type: "room.start", spawns });
    const loading = await readAll();
    const { runId } = loading[0];
    for (const state of loading) {
      assert.equal(state.phase, "loading");
      assert.deepEqual(state.spawns, spawns);
    }
    const input = {
      type: "player.input",
      runId,
      seq: 1,
      moveX: 1,
      moveY: -1,
      jumpHeld: false,
      jumpId: 1,
    };
    clients[1].send(input);
    for (const c of clients.slice(0, 4)) c.send({ type: "world.ready", runId });
    for (const c of clients) await checkQueue(c);
    clients[4].send({ type: "world.ready", runId });
    for (const state of await readAll()) assert.equal(state.phase, "playing");
    host.send(input);
    for (const invalid of [
      { role: "guest2" },
      { x: 500 },
      { moveX: 2 },
      { moveY: "1" },
      { jumpHeld: 1 },
      { seq: -1 },
      { jumpId: 0.1 },
      { runId: "old" },
    ]) {
      clients[1].send({ ...input, ...invalid });
    }
    for (const [i, c] of clients.entries()) {
      if (!i) continue;
      c.send(input);
      assert.deepEqual(await host.next(), { ...input, role: roles[i] });
      c.send(input);
    }
    for (let seq = 2; seq <= 15; seq++) {
      clients[1].send({ ...input, seq });
      assert.equal((await host.next()).seq, seq);
    }
    const knights = roles.map((role, i) => ({
      role,
      x: 32 + i * 64,
      y: -32,
      vx: 0,
      vy: 0,
      z: 0,
      vz: 0,
      groundLevel: 1,
      action: "idle",
      facing: 0,
      flipX: false,
      hp: 5,
      respawn: 0,
      seq: i ? 1 : 0,
      jumpId: i ? 1 : 0,
    }));
    const frame = { type: "world.snapshot", runId, tick: 1, knights };
    clients[3].send(frame);
    for (const bad of [
      { tick: -1 },
      { runId: "old" },
      { knights: knights.slice(1) },
      { knights: [knights[1], ...knights.slice(1)] },
      ...[
        { x: null },
        { jumpId: 9 },
        { seq: 6 },
        { action: "attack" },
        { z: 1e9 },
      ].map((fields) => ({
        knights: [{ ...knights[0], ...fields }, ...knights.slice(1)],
      })),
    ]) {
      host.send({ ...frame, ...bad });
    }
    host.send(frame);
    for (const c of clients.slice(1)) assert.deepEqual(await c.next(), frame);
    host.send(frame);
    clients[4].send({ type: "chat.send", text: "All set", clientMessageId: 1 });
    for (const reply of await readAll()) assert.equal(reply.sender, "guest4");
    for (const c of clients) await checkQueue(c);
    const closed = clients
      .filter((c) => c !== clients[2])
      .map((c) => once(c.socket, "close"));
    clients[2].socket.close();
    for (const [event] of await Promise.all(closed))
      assert.equal(event.reason, "guest_left");
  },
);

test(
  "invalid gameplay traffic has a separate bounded budget",
  { timeout: 15000 },
  async (t) => {
    const { connect, stop } = startLocal();
    t.after(stop);
    const host = await connect("Alice");
    await host.next();
    const closed = once(host.socket, "close");
    for (let i = 0; i < 41; i++) host.send({ type: "player.input", moveX: 9 });
    assert.equal((await closed)[0].code, 4429);
  },
);
