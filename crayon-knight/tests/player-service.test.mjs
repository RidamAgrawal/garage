import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createServer } from "vite";

const profile = {
  username: "Knight_1",
  avatarId: 7,
};

const save = {
  highScore: 1500,
  updatedAt: "2026-01-01T00:00:00Z",
};

const ok = (data) => Response.json({ success: true, ...data });

const session = (id = "one") =>
  ok({
    user: {
      id,
      email: id + "@example.test",
    },
  });

const denied = () => new Response(null, { status: 401 });

const success = (data) => ({ success: true, data });

const paths = () => calls.map((c) => c.url);

let vite, auth, player, storage, CloudSaveController, calls, replies;

before(async () => {
  vite = await createServer({
    server: {
      middlewareMode: true,
      ws: false,
      watch: null,
    },
    optimizeDeps: {
      noDiscovery: true,
    },
    appType: "custom",
  });

  auth = (await vite.ssrLoadModule("/src/services/AuthService.ts")).authService;

  player = (await vite.ssrLoadModule("/src/services/PlayerService.ts"))
    .playerService;
  storage = (await vite.ssrLoadModule("/src/services/StorageService.ts"))
    .storageService;
  ({ CloudSaveController } = await vite.ssrLoadModule(
    "/src/ui/controllers/CloudSaveControllers.ts",
  ));
});

after(() => vite?.close());

beforeEach(async (t) => {
  calls = [];
  replies = [session()];

  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, ...init });

    const next = replies.shift();

    if (next instanceof Error) throw next;

    return next;
  });

  assert.equal((await auth.restoreSession()).status, "authenticated");

  calls.length = 0;
});

test("reads profiles and saves, including missing rows", async () => {
  replies.push(
    ok({ profile }),
    ok({ save }),
    ok({ profile: null }),
    ok({ save: null }),
  );

  assert.deepEqual(await player.getProfile(), success(profile));
  assert.deepEqual(await player.getSave(), success(save));
  assert.deepEqual(await player.getProfile(), success(null));
  assert.deepEqual(await player.getSave(), success(null));

  assert.deepEqual(paths(), [
    "/api/player/profile",
    "/api/player/save",
    "/api/player/profile",
    "/api/player/save",
  ]);

  for (const call of calls) {
    assert.equal(call.method, "GET");
    assert.equal(call.credentials, "same-origin");
    assert.equal(call.body, undefined);
  }
});

test("posts only the profile fields and score", async () => {
  replies.push(ok({ profile }), ok({ save }));

  assert.deepEqual(await player.updateProfile("Knight_1", 7), success(profile));

  assert.deepEqual(await player.submitScore(500), success(save));

  assert.deepEqual(paths(), [
    "/api/player/profile/update",
    "/api/player/score",
  ]);

  assert.deepEqual(
    calls.map((c) => JSON.parse(c.body)),
    [profile, { score: 500 }],
  );
  assert.equal(calls[0].headers["X-Run-Owner"], undefined);
  assert.equal(calls[1].headers["X-Run-Owner"], "one");

  for (const call of calls) {
    assert.equal(call.method, "POST");
    assert.equal(call.credentials, "same-origin");
    assert.equal(call.headers["Content-Type"], "application/json");
  }
});

test("rejects malformed and unconfirmed results", async () => {
  replies.push(
    ok({ profile: { ...profile, avatarId: 29 } }),
    ok({ save: { ...save, highScore: -1 } }),
    ok({ profile }),
    ok({ save }),
    new Response("bad JSON"),
  );

  assert.equal((await player.getProfile()).status, 502);
  assert.equal((await player.getSave()).status, 502);
  assert.equal((await player.updateProfile("Knight_1", 8)).status, 502);
  assert.equal((await player.submitScore(2000)).status, 502);
  assert.equal((await player.getSave()).status, 502);
});

test("preserves username conflicts without retrying", async () => {
  const message = "Username already taken.";

  replies.push(Response.json({ success: false, message }, { status: 409 }));

  assert.deepEqual(await player.updateProfile("Knight_1", 7), {
    success: false,
    status: 409,
    message,
  });

  assert.equal(calls.length, 1);
});

test("handles offline and timeout failures", async () => {
  replies.push(
    new TypeError("offline"),
    new DOMException("late", "TimeoutError"),
  );

  assert.deepEqual(await player.getSave(), {
    success: false,
    status: 0,
    message: "Unable to connect",
  });

  assert.deepEqual(await player.getSave(), {
    success: false,
    status: 0,
    message: "Request timed out",
  });

  assert.equal(calls.length, 2);
});

test("guests make no player request", async () => {
  replies.push(denied(), denied());

  assert.equal((await auth.restoreSession()).status, "guest");

  assert.equal((await player.getProfile()).status, 401);

  assert.deepEqual(paths(), ["/api/auth/me", "/api/auth/refresh"]);
});

test("refreshes and retries the same score", async () => {
  replies.push(denied(), denied(), session(), ok({ save }));

  assert.deepEqual(await player.submitScore(500), success(save));

  assert.deepEqual(paths(), [
    "/api/player/score",
    "/api/auth/me",
    "/api/auth/refresh",
    "/api/player/score",
  ]);

  assert.equal(calls[0].body, calls[3].body);
  assert.equal(calls[0].headers["X-Run-Owner"], "one");
  assert.equal(calls[3].headers["X-Run-Owner"], "one");
});

test("stops after one retry", async () => {
  replies.push(denied(), session(), denied());

  assert.equal((await player.getSave()).status, 401);

  assert.deepEqual(paths(), [
    "/api/player/save",
    "/api/auth/me",
    "/api/player/save",
  ]);
});

test("never retries a write under another account", async () => {
  replies.push(denied(), session("two"));

  assert.equal((await player.submitScore(500)).status, 401);

  assert.deepEqual(paths(), ["/api/player/score", "/api/auth/me"]);
});

test("two expired reads share a refresh", async () => {
  replies.push(
    denied(),
    denied(),
    denied(),
    session(),
    ok({ save }),
    ok({ save }),
  );

  const results = await Promise.all([player.getSave(), player.getSave()]);

  assert.deepEqual(results, [success(save), success(save)]);

  assert.equal(paths().filter((p) => p === "/api/auth/refresh").length, 1);
});

test("discards an old response after an account switch", async () => {
  let finish;

  const pending = new Promise((resolve) => {
    finish = resolve;
  });

  replies.push(pending, session("two"));

  const request = player.getSave();

  await auth.restoreSession();

  finish(ok({ save }));

  assert.equal((await request).status, 401);
});

test("a valid save survives a simultaneous session check", async () => {
  let finish;

  const pending = new Promise((resolve) => {
    finish = resolve;
  });

  replies.push(denied(), ok({ save }), pending, ok({ profile }));

  const both = Promise.all([player.getProfile(), player.getSave()]);

  await new Promise((resolve) => setImmediate(resolve));

  finish(session());

  assert.deepEqual(await both, [success(profile), success(save)]);

  assert.deepEqual(paths(), [
    "/api/player/profile",
    "/api/player/save",
    "/api/auth/me",
    "/api/player/profile",
  ]);
});

test("a guest run stays local even if a user has since signed in", async (t) => {
  const update = t.mock.method(storage, "updateHighScore", () => false);
  t.mock.method(storage, "load", () => ({ highScore: 250 }));
  const run = new CloudSaveController(null, 100);
  await run.save();
  assert.equal(run.best, 250);
  assert.deepEqual(update.mock.calls[0].arguments, [100]);
  assert.equal(calls.length, 0);
});

test("a completed run submits once and accepts a zero best", async () => {
  const run = new CloudSaveController("one", 0);
  replies.push(ok({ save: { ...save, highScore: 0 } }));
  const first = run.save();
  assert.equal(run.busy, true);
  await Promise.all([first, run.save()]);
  await run.save();
  assert.equal(run.best, 0);
  assert.equal(run.busy, false);
  assert.equal(run.failure, null);
  assert.deepEqual(paths(), ["/api/player/score"]);
});

test("offline and server failures allow retrying only the captured score", async (t) => {
  const update = t.mock.method(storage, "updateHighScore", () => false);
  const run = new CloudSaveController("one", 500);
  replies.push(
    new TypeError("offline"),
    new Response(null, { status: 502 }),
    ok({ save }),
  );
  for (let i = 0; i < 2; i++) {
    await run.save();
    assert.equal(run.failure, "retry");
    assert.equal(run.best, null);
    assert.equal(run.busy, false);
  }
  await run.save();
  assert.equal(run.failure, null);
  assert.equal(run.message, "");
  assert.equal(run.best, save.highScore);
  assert.equal(update.mock.callCount(), 0);
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.deepEqual(JSON.parse(call.body), { score: 500 });
    assert.equal(call.headers["X-Run-Owner"], "one");
  }
});

test("a different run owner blocks submission before fetch", async () => {
  const run = new CloudSaveController("two", 500);
  await run.save();
  assert.equal(run.failure, "session");
  assert.equal(calls.length, 0);
});

test("a server account mismatch locks the run without a second POST", async () => {
  const run = new CloudSaveController("one", 500);
  replies.push(new Response(null, { status: 409 }));
  await run.save();
  await run.save();
  assert.equal(run.failure, "session");
  assert.equal(run.best, null);
  assert.deepEqual(paths(), ["/api/player/score"]);
});

test("an account switch during a save discards the old best", async () => {
  const run = new CloudSaveController("one", 500);
  const { promise, resolve } = Promise.withResolvers();
  replies.push(promise, session("two"));
  const pending = run.save();
  await auth.restoreSession();
  resolve(ok({ save }));
  await pending;
  assert.equal(run.failure, "session");
  assert.equal(run.best, null);
  assert.equal(run.busy, false);
});
