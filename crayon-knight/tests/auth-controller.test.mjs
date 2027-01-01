import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

const email = "knight@example.com";
const password = "my test password";
const ok = () => Response.json({ success: true, message: "Done" });
const session = () =>
  Response.json({ success: true, user: { id: "1", email } });
const denied = () =>
  Response.json({ success: false, message: "Expired" }, { status: 401 });

test("authentication controller", async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
    ssr: { noExternal: ["phaser"] },
    plugins: [
      {
        name: "controller-test-events",
        enforce: "pre",
        resolveId: (id) => (id === "phaser" ? "\0phaser-test" : undefined),
        load: (id) =>
          id === "\0phaser-test"
            ? 'import { EventEmitter } from "node:events"; export default { Events: { EventEmitter } };'
            : undefined,
      },
    ],
  });
  t.after(() => vite.close());
  const { AuthController } = await vite.ssrLoadModule(
    "/src/ui/controllers/AuthController.ts",
  );
  const { ProfileController } = await vite.ssrLoadModule(
    "/src/ui/controllers/ProfileController.ts",
  );
  const { EventBus } = await vite.ssrLoadModule("/src/events/EventBus.ts");
  const { EventKeys } = await vite.ssrLoadModule("/src/constants/EventKeys.ts");

  function setup(t, ...replies) {
    let now = 100_000;
    t.mock.method(Date, "now", () => now);
    const calls = [];
    const states = [];
    const onChange = (state) => states.push(state.status);
    EventBus.on(EventKeys.AUTH_STATE_CHANGED, onChange);
    t.after(() => EventBus.off(EventKeys.AUTH_STATE_CHANGED, onChange));
    t.mock.method(globalThis, "fetch", async (url, init) => {
      calls.push([url, init.body && JSON.parse(init.body)]);
      return replies.shift();
    });
    return {
      form: new AuthController(),
      calls,
      states,
      tick: (ms) => {
        now += ms;
      },
    };
  }

  await t.test(
    "a profile error stays distinct from a missing username on retry",
    async (t) => {
      const { form } = setup(
        t,
        session(),
        Response.json({ success: false, message: "Offline" }, { status: 503 }),
        Response.json({ success: true, profile: null }),
      );
      await form.restoreSession();
      const check = new ProfileController();
      await check.load();
      assert.equal(check.ready, false);
      assert.equal(check.busy, false);
      assert.equal(check.message, "Offline");

      await check.load();
      assert.equal(check.ready, true);
      assert.equal(check.username, "");
    },
  );

  await t.test(
    "profile edits are saved once for the signed-in player",
    async (t) => {
      const profile = { username: "Knight_1", avatarId: 28 };
      const { form, calls } = setup(
        t,
        session(),
        Response.json({ success: true, profile: null }),
        Response.json({ success: true, profile }),
        ok(),
      );
      await form.restoreSession();
      const editor = new ProfileController();
      await editor.load();
      assert.equal(editor.ready, true);
      assert.equal(editor.avatarId, 1);
      assert.equal(editor.username, "");
      await editor.save("x");
      assert.equal(calls.length, 2);
      editor.avatarId = 28;
      await Promise.all([editor.save(profile.username), editor.save("Other")]);
      assert.equal(editor.busy, false);
      assert.equal(editor.username, profile.username);
      assert.deepEqual(calls.slice(1), [
        ["/api/player/profile", undefined],
        ["/api/player/profile/update", profile],
      ]);
      await form.logout();
      await editor.save("Other");
      assert.equal(editor.ready, false);
      assert.equal(calls.length, 4);
    },
  );

  await t.test(
    "either provider locks all sign-in methods until Back",
    async (t) => {
      const { form, calls, states } = setup(t);
      const redirects = [];
      globalThis.window = {
        location: { assign: (url) => redirects.push(url) },
      };
      t.after(() => {
        delete globalThis.window;
      });

      for (const provider of ["google", "facebook"]) {
        assert.equal(form.startOAuth(provider), true);
        assert.equal(form.isLoading, true);
        assert.equal(form.startOAuth("google"), false);
        assert.equal(form.startOAuth("facebook"), false);
        assert.equal(await form.login(email, password), false);
        form.setMode("signup");
        assert.equal(form.mode, "login");

        assert.equal(form.resetOAuth(), true);
        assert.equal(form.isLoading, false);
        assert.equal(form.resetOAuth(), false);
      }
      assert.deepEqual(redirects, [
        "/api/auth/oauth/start?provider=google",
        "/api/auth/oauth/start?provider=facebook",
      ]);
      assert.deepEqual(calls, []);
      assert.deepEqual(states, []);
    },
  );

  await t.test("OAuth cannot interrupt email or signup", async (t) => {
    const { form, calls } = setup(t, denied());
    const pending = form.login(email, password);
    assert.equal(form.resetOAuth(), false);
    assert.equal(form.startOAuth("google"), false);
    assert.equal(form.startOAuth("facebook"), false);
    assert.equal(form.isLoading, true);
    assert.equal(await pending, false);
    assert.equal(form.isLoading, false);
    assert.equal(calls.length, 1);

    form.setMode("signup");
    assert.equal(form.startOAuth("google"), false);
    assert.equal(form.startOAuth("facebook"), false);
    assert.equal(form.error, "");
  });

  await t.test("failed OAuth navigation allows an immediate retry", (t) => {
    const { form } = setup(t);
    const assign = t.mock.fn();
    globalThis.window = { location: { assign } };
    t.after(() => {
      delete globalThis.window;
    });

    for (const name of ["Google", "Facebook"]) {
      const provider = name.toLowerCase();
      assign.mock.mockImplementationOnce(() => {
        throw new Error("Navigation blocked");
      });
      assert.equal(form.startOAuth(provider), false);
      assert.equal(form.isLoading, false);
      assert.equal(
        form.error,
        `Unable to open ${name} sign-in. Please try again.`,
      );
      assert.equal(form.startOAuth(provider), true);
      assert.equal(form.error, "");
      assert.equal(form.resetOAuth(), true);
    }
    assert.equal(assign.mock.callCount(), 4);
  });

  await t.test("OAuth notices leave the session intact", async (context) => {
    const { form, calls, states } = setup(context, session());
    await form.restoreSession();
    const location = new URL("https://game.example.com/play?slot=2");
    const state = { slot: 2 };
    const history = {
      state,
      replaceState(nextState, title, url) {
        assert.equal(nextState, state);
        location.href = new URL(url, location).href;
      },
    };
    globalThis.window = { location, history };
    context.after(() => {
      delete globalThis.window;
    });
    for (const [hash, message] of [
      ["#oauth-cancelled", "Sign-in was cancelled."],
      ["#oauth-error", "Unable to sign in. Please try again."],
    ]) {
      location.hash = hash;
      assert.equal(form.consumeOAuthNotice(), message);
      assert.equal(location.href, "https://game.example.com/play?slot=2");
      assert.equal(form.consumeOAuthNotice(), "");
    }
    for (const hash of [
      "#help",
      "#oauth-error=private",
      "#error=access_denied",
    ]) {
      location.hash = hash;
      assert.equal(form.consumeOAuthNotice(), "");
      assert.equal(location.hash, hash);
    }
    assert.equal(form.authState.status, "authenticated");
    assert.deepEqual(states, ["authenticated"]);
    assert.equal(calls.length, 1);
  });

  await t.test(
    "signup blocks duplicate submissions and resends only after cooldown",
    async (t) => {
      const { form, calls, states, tick } = setup(
        t,
        ok(),
        denied(),
        ok(),
        session(),
      );
      assert.equal(form.canResend, false);
      form.setMode("signup");
      assert.equal(await form.signup("invalid", password, password), false);
      assert.equal(await form.signup(email, password, "wrong"), false);
      assert.equal(calls.length, 0);
      const pending = form.signup(" " + email, password, password);
      assert.equal(form.isLoading, true);
      form.setMode("login");
      assert.equal(form.mode, "signup");
      assert.equal(await form.signup(email, password, password), false);
      assert.equal(await pending, true);
      assert.equal(form.mode, "verify-signup");
      assert.equal(form.email, email);
      assert.equal(await form.verifyOtp("123"), false);
      assert.equal(form.message, "");
      tick(59_999);
      assert.equal(form.resendSecondsRemaining, 1);
      assert.equal(await form.resendOtp(), false);
      tick(1);
      assert.equal(await form.resendOtp(), false);
      assert.equal(form.error, "Expired");
      assert.equal(form.canResend, true);
      assert.equal(await form.resendOtp(), true);
      assert.deepEqual(calls.at(-1), ["/api/auth/resend", { email }]);
      assert.equal(form.resendSecondsRemaining, 60);
      assert.equal(await form.verifyOtp("012345"), true);
      assert.deepEqual(calls.at(-1), [
        "/api/auth/verify",
        { email, otp: "012345" },
      ]);
      assert.deepEqual(states, ["authenticated"]);
      assert.equal(form.email, "");
      assert.equal(form.canResend, false);
    },
  );

  await t.test(
    "recovery resends via forgot-password and can recover from a spent grant",
    async (t) => {
      const { form, calls, states, tick } = setup(
        t,
        ok(),
        ok(),
        ok(),
        denied(),
        ok(),
        ok(),
        ok(),
      );
      assert.equal(await form.resetPassword(password, password), false);
      form.setMode("forgot-password");
      await form.forgotPassword(email);
      tick(60_000);
      await form.resendOtp();
      assert.deepEqual(calls.at(-1), ["/api/auth/forgot-password", { email }]);
      await form.verifyOtp("123456");
      assert.equal(form.mode, "reset-password");
      assert.equal(await form.resetPassword(password, "wrong"), false);
      assert.equal(await form.resetPassword(password, password), false);
      assert.equal(form.mode, "verify-recovery");
      assert.equal(form.error, "Expired");
      tick(60_000);
      await form.resendOtp();
      await form.verifyOtp("654321");
      assert.deepEqual(states, []);
      assert.equal(await form.resetPassword(password, password), true);
      assert.equal(form.mode, "login");
      assert.equal(form.email, "");
      assert.equal(form.message, "Done");
      assert.deepEqual(states, ["guest"]);
    },
  );

  await t.test(
    "menu and sign-in controllers share session changes across retry and logout",
    async (t) => {
      const { form, states } = setup(
        t,
        new Response(null, { status: 503 }),
        denied(),
        denied(),
        session(),
        ok(),
      );
      const menu = new AuthController();
      await menu.restoreSession();
      assert.equal(menu.authState.status, "unavailable");
      await menu.restoreSession();
      assert.equal(menu.authState.status, "guest");
      assert.equal(await form.login(email, password), true);
      assert.equal(menu.authState.status, "authenticated");
      assert.equal(await menu.logout(), true);
      assert.equal(form.authState.status, "guest");
      assert.deepEqual(states, [
        "unavailable",
        "guest",
        "authenticated",
        "guest",
      ]);
    },
  );

  await t.test(
    "navigation clears stale verification state and logout publishes unavailable",
    async (t) => {
      const { form, states } = setup(
        t,
        ok(),
        session(),
        session(),
        new Response(null, { status: 502 }),
      );
      await form.forgotPassword(email);
      form.setMode("login");
      assert.equal(form.email, "");
      assert.equal(form.message, "");
      assert.equal(form.resendSecondsRemaining, 0);
      assert.equal(await form.resendOtp(), false);
      await form.restoreSession();
      assert.equal(await form.login(email, password), true);
      assert.equal(await form.logout(), false);
      assert.equal(form.isLoading, false);
      assert.equal(form.authState.status, "unavailable");
      assert.deepEqual(states, [
        "authenticated",
        "authenticated",
        "unavailable",
      ]);
    },
  );
});
