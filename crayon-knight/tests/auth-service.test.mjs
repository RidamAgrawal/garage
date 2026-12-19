import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

const user = { id: "player-1", email: "player@example.com" };
const session = () => Response.json({ success: true, user });
const success = () => Response.json({ success: true });
const unauthorized = () => new Response(null, { status: 401 });

test("frontend authentication", async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    appType: "custom",
  });
  t.after(() => vite.close());
  const { AuthService } = await vite.ssrLoadModule(
    "/src/services/AuthService.ts",
  );

  function setup(t, ...replies) {
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, options) => {
      calls.push([url, options.method, options.body]);
      const response = replies.shift();
      if (response instanceof Error) throw response;
      return response;
    });
    return { service: new AuthService(), calls };
  }

  await t.test(
    "shares pending checks, refreshes once on 401 and permits later retries",
    async (t) => {
      const { service, calls } = setup(
        t,
        unauthorized(),
        session(),
        unauthorized(),
        unauthorized(),
      );
      assert.equal(service.authState.status, "checking");
      const first = service.restoreSession();
      assert.equal(service.restoreSession(), first);
      assert.deepEqual(await first, { status: "authenticated", user });
      assert.deepEqual(service.currentUser, user);
      assert.deepEqual(calls, [
        ["/api/auth/me", "GET", undefined],
        ["/api/auth/refresh", "POST", "{}"],
      ]);
      assert.deepEqual(await service.restoreSession(), { status: "guest" });
      assert.equal(service.currentUser, null);
      assert.equal(calls.length, 4);
    },
  );

  await t.test(
    "no refresh on outages or malformed success responses",
    async (t) => {
      const { service, calls } = setup(
        t,
        success(),
        Response.json({ success: true, user: { id: 5, email: null } }),
        new Response("gateway error", { status: 502 }),
        new Error("offline"),
        session(),
      );
      for (let i = 0; i < 4; i++) {
        assert.equal((await service.restoreSession()).status, "unavailable");
        assert.equal(service.isAuthenticated, false);
      }
      assert.equal((await service.restoreSession()).status, "authenticated");
      assert.deepEqual(
        calls.map((c) => c[0]),
        Array(5).fill("/api/auth/me"),
      );
    },
  );

  await t.test(
    "validates session responses and keeps recovery separate from login",
    async (t) => {
      const { service, calls } = setup(
        t,
        success(),
        new Response("bad gateway", { status: 502 }),
        success(),
        session(),
        success(),
        session(),
        success(),
      );
      assert.equal((await service.login(user.email, "password")).status, 502);
      assert.equal((await service.login(user.email, "password")).status, 502);
      await service.verifyRecovery(user.email, "001234");
      assert.equal(service.currentUser, null);
      await service.verify(user.email, "001234");
      assert.deepEqual(JSON.parse(calls.at(-1)[2]), {
        email: user.email,
        otp: "001234",
      });
      assert.equal(service.isAuthenticated, true);
      await service.logout();
      assert.equal(service.authState.status, "guest");
      await service.login(" " + user.email + " ", "  password  ");
      assert.deepEqual(JSON.parse(calls.at(-1)[2]), {
        email: user.email,
        password: "  password  ",
      });
      assert.equal(service.isAuthenticated, true);
      await service.resetPassword("replacement password");
      assert.equal(service.authState.status, "guest");
    },
  );

  await t.test(
    "a slow restore cannot run a refresh after sign-out",
    async (t) => {
      let finish;
      const pending = new Promise((resolve) => {
        finish = resolve;
      });
      const { service, calls } = setup(
        t,
        pending,
        session(),
        success(),
        session(),
        new Error("offline"),
      );
      const restore = service.restoreSession();
      const logout = service.logout();
      await Promise.resolve();
      assert.equal(calls.length, 1);
      finish(unauthorized());
      await Promise.all([restore, logout]);
      assert.deepEqual(
        calls.map((c) => c[0]),
        ["/api/auth/me", "/api/auth/refresh", "/api/auth/logout"],
      );
      assert.equal(service.authState.status, "guest");
      await service.restoreSession();
      assert.equal(service.isAuthenticated, true);
      await service.logout();
      assert.equal(service.authState.status, "unavailable");
      assert.equal(service.currentUser, null);
    },
  );
});
