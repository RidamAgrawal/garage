import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import create, {
  config as createConfig,
} from "../netlify/functions/rooms-create.mts";
import join, {
  config as joinConfig,
} from "../netlify/functions/rooms-join.mts";
import { startLocal } from "./local.mjs";

const origin = "http://localhost:8888";

async function request(handler, account, body = {}, headers = {}) {
  const path = handler === create ? createConfig.path : joinConfig.path;
  const response = await handler(
    new Request(origin + path, {
      method: "POST",
      headers: {
        origin,
        "Content-Type": "application/json",
        cookie: account
          ? "ck_access=test-" + account + "; ck_refresh=private"
          : "",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    { ip: "192.0.2.1" },
  );
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  return { status: response.status, data: await response.json() };
}

test("Netlify room API to local Worker", { timeout: 30_000 }, async (t) => {
  const service = startLocal();
  t.after(service.stop);
  const url = (await service.ready).origin;
  const env = process.env;
  process.env = {
    ...env,
    SUPABASE_URL: "https://db.example.test",
    SUPABASE_PUBLISHABLE_KEY: "test",
    ROOM_SERVICE_URL: url,
    ROOM_SERVICE_SECRET: service.key,
  };
  t.after(() => {
    process.env = env;
  });
  const realFetch = globalThis.fetch;
  const forwarded = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const target = new URL(input);
    if (target.origin === url) {
      forwarded.push({
        headers: new Headers(init.headers),
        body: JSON.parse(init.body),
      });
      return realFetch(input, init);
    }
    assert.equal(target.origin, "https://db.example.test");
    const id = init.headers.get("Authorization").replace("Bearer test-", "");
    if (id === "expired") return new Response(null, { status: 401 });
    if (target.pathname === "/auth/v1/user")
      return Response.json({ id, email: id + "@example.test" });
    assert.equal(target.pathname, "/rest/v1/ck_player_profiles");
    return Response.json(
      id === "missing"
        ? []
        : [
            {
              user_id: id === "wrong" ? "other" : id,
              username: id === "unnamed" ? null : "Knight_" + id,
              avatar_id: id === "Bob" ? 28 : 1,
            },
          ],
    );
  });

  await t.test(
    "Reject forged identity, cross-site POST, bad sessions and missing profiles before reserving",
    async () => {
      assert.equal(createConfig.path, "/api/rooms/create");
      assert.equal(joinConfig.path, "/api/rooms/join");
      assert.equal(
        (await request(create, "Alice", { accountId: "Bob" })).status,
        400,
      );
      assert.equal(
        (
          await request(join, "Bob", {
            code: "ABCDEFGH",
            username: "Alice",
            avatarId: 5,
          })
        ).status,
        400,
      );
      assert.equal((await request(join, "Alice", { code: "bad" })).status, 400);
      assert.equal(
        (await request(join, "Alice", { code: "ABCDEFGH", role: "host" }))
          .status,
        400,
      );
      assert.equal(
        (
          await request(
            create,
            "Alice",
            {},
            { origin: "https://other.example" },
          )
        ).status,
        403,
      );
      for (const id of ["", "expired"])
        assert.equal((await request(create, id)).status, 401);
      for (const id of ["missing", "wrong", "unnamed"])
        assert.equal((await request(create, id)).status, 403);
      assert.equal(forwarded.length, 0);
    },
  );

  await t.test(
    "The Worker refuses unauthenticated reservations and header-based redemption",
    async () => {
      for (const auth of ["", "Bearer " + crypto.randomUUID()]) {
        assert.equal(
          (
            await realFetch(url + "/create", {
              method: "POST",
              headers: { Authorization: auth },
            })
          ).status,
          401,
        );
      }
      assert.equal((await realFetch(url + "/claim")).status, 404);
    },
  );

  await t.test(
    "The Worker rejects malformed profiles before creating a seat",
    async () => {
      for (const invalid of [
        { username: "Ab" },
        { username: "a".repeat(21) },
        { username: "Bad name" },
        { avatarId: 0 },
        { avatarId: 29 },
        { avatarId: 1.5 },
        { avatarId: "1" },
      ]) {
        const response = await realFetch(url + "/create", {
          method: "POST",
          headers: { Authorization: "Bearer " + service.key },
          body: JSON.stringify({
            accountId: "Alice",
            ip: "192.0.2.1",
            username: "Alice",
            avatarId: 1,
            ...invalid,
          }),
        });
        assert.equal(response.status, 400);
      }
    },
  );

  await t.test(
    "Verified accounts reserve distinct roles with 30-second single-use tickets",
    async () => {
      const start = Date.now();
      const { status, data: host } = await request(create, "Alice");
      assert.equal(status, 200);
      assert.equal(host.success, true);
      assert.equal(host.role, "host");
      assert.ok(
        host.expiresAt >= start + 30_000 &&
          host.expiresAt <= Date.now() + 30_000,
      );
      assert.deepEqual(Object.keys(host).sort(), [
        "code",
        "expiresAt",
        "role",
        "roomId",
        "socketUrl",
        "success",
        "ticket",
      ]);
      assert.equal(
        host.socketUrl.startsWith(url.replace("http:", "ws:") + "/socket/"),
        true,
      );
      assert.equal(host.socketUrl.includes(host.ticket), false);
      assert.equal(host.socketUrl.includes(host.code), false);
      assert.deepEqual(forwarded[0].body, {
        accountId: "Alice",
        username: "Knight_Alice",
        avatarId: 1,
        ip: "192.0.2.1",
      });
      assert.equal(forwarded[0].headers.has("cookie"), false);
      assert.equal(forwarded[0].headers.has("apikey"), false);
      const code = host.code.toLowerCase();
      assert.equal((await request(join, "Alice", { code })).status, 409);
      const guest = await request(join, "Bob", { code });
      assert.equal(guest.status, 200);
      assert.equal(guest.data.roomId, host.roomId);
      assert.equal(guest.data.role, "guest");
      assert.notEqual(guest.data.ticket, host.ticket);
      assert.equal((await request(join, "Bob", { code })).status, 409);
      const other = await request(create, "David");
      assert.equal(
        (await service.claim({ ...host, socketUrl: other.data.socketUrl }))
          .closeCode,
        4401,
      );
      assert.equal((await service.claim(guest.data)).closeCode, 4409);
      const claims = await Promise.all([
        service.claim(host),
        service.claim(host),
      ]);
      assert.equal(claims.filter((c) => c.closeCode === 4401).length, 1);
      const owner = claims.find((c) => c.socket);
      const hostPlayer = {
        role: "host",
        username: "Knight_Alice",
        avatarId: 1,
        ready: false,
      };
      assert.deepEqual((await owner.next()).roster, [hostPlayer]);
      const visitor = await service.claim(guest.data);
      const joined = await visitor.next();
      assert.equal(joined.roomId, host.roomId);
      assert.deepEqual(joined.roster, [
        hostPlayer,
        { role: "guest", username: "Knight_Bob", avatarId: 28, ready: false },
      ]);
      assert.deepEqual((await owner.next()).roster, joined.roster);
      assert.equal((await service.claim(guest.data)).closeCode, 4401);
      owner.socket.close();
    },
  );

  await t.test(
    "Missing or unsafe service configuration fails closed",
    async () => {
      delete process.env.ROOM_SERVICE_SECRET;
      assert.equal((await request(create, "Alice")).status, 503);
      process.env.ROOM_SERVICE_SECRET = service.key;
      process.env.ROOM_SERVICE_URL = "http://external.example";
      assert.equal((await request(create, "Alice")).status, 503);
    },
  );
});

test("Unclaimed tickets expire and release the room", async (t) => {
  const service = startLocal({ expireTickets: true });
  t.after(service.stop);
  const host = await service.reserve("Alice");
  assert.equal((await service.claim(host)).closeCode, 4401);
  assert.equal((await service.reserve("Bob", host.code)).status, 404);
});

test("Only the exact game origin can start a handshake", async (t) => {
  const service = startLocal();
  t.after(service.stop);
  const host = await service.reserve("Alice");
  for (const site of [
    "",
    "null",
    origin + ".example",
    "https://example.org",
    "http://localhost:3000",
  ]) {
    assert.equal((await service.open(host, site)).status, 403);
  }
});

test(
  "The first frame must authenticate before any room data is delivered",
  { timeout: 15000 },
  async (t) => {
    const service = startLocal();
    t.after(service.stop);
    const host = await service.reserve("Alice");
    for (const wrong of [
      { type: "chat.send", clientMessageId: 1, text: "hello" },
      { type: "room.auth", ticket: "wrong" },
      "{",
    ]) {
      const client = await service.open(host);
      const received = [];
      client.socket.addEventListener("message", (event) =>
        received.push(event.data),
      );
      const closed = once(client.socket, "close");
      if (typeof wrong === "string") client.socket.send(wrong);
      else client.send(wrong);
      assert.equal((await closed)[0].code, 4401);
      assert.equal(received.length, 0);
    }
    const owner = await service.claim(host);
    await owner.next();
    const silent = await service.open(host);
    const leaked = [];
    silent.socket.addEventListener("message", (event) =>
      leaked.push(event.data),
    );
    const timedOut = once(silent.socket, "close");
    owner.send({ type: "chat.send", clientMessageId: 1, text: "Private" });
    assert.equal((await owner.next()).text, "Private");
    owner.send({ type: "ping" });
    assert.deepEqual(await owner.next(), { type: "pong" });
    assert.equal((await timedOut)[0].code, 4408);
    assert.deepEqual(leaked, []);
    owner.socket.close();
  },
);

test("Join attempts are limited across rooms by account and by address", async (t) => {
  const service = startLocal();
  t.after(service.stop);
  for (let i = 0; i < 10; i++) {
    assert.equal(
      (await service.reserve("Alice", "ABCD2345", "192.0.2." + i)).status,
      404,
    );
  }
  assert.equal(
    (await service.reserve("Alice", "EFGH6789", "192.0.2.99")).status,
    429,
  );
  for (let i = 0; i < 30; i++) {
    assert.equal((await service.reserve("User" + i, "ABCD2345")).status, 404);
  }
  assert.equal((await service.reserve("Bob", "EFGH6789")).status, 429);
  assert.equal(
    (await service.reserve("Bob", "EFGH6789", "192.0.2.101")).status,
    404,
  );
});
