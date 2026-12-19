import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

const email = "player@example.com";
const password = "  unchanged password  ";
const otp = "012345";
const session = {
  access_token: "access",
  refresh_token: "refresh",
  expires_in: 3600,
  user: { id: "player", email, private_field: "hidden" },
};
const origin = "https://crayon-knight.netlify.app";
const localOrigin = "http://localhost:8888";
const json = (data, status = 200) => Response.json(data, { status });
const expiredPkce =
  "ck_pkce=; Path=/api/auth/oauth/callback; Max-Age=0; HttpOnly; SameSite=Lax; Secure";

test("auth endpoints", async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    appType: "custom",
  });
  const oldEnv = process.env;
  process.env = {
    ...oldEnv,
    SUPABASE_URL: "https://auth.example.com/",
    SUPABASE_PUBLISHABLE_KEY: "test",
  };
  t.after(async () => {
    process.env = oldEnv;
    await vite.close();
  });
  const calls = [];
  const replies = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({
      url,
      method: init.method,
      auth: init.headers.get("Authorization"),
      key: init.headers.get("apikey"),
      body: init.body && JSON.parse(init.body),
    });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    if (!reply) throw Error("Unexpected request");
    return reply;
  });

  async function request(
    route,
    body = {},
    cookie = "",
    headers = {},
    method = route === "me" ? "GET" : "POST",
  ) {
    const mod = await vite.ssrLoadModule(
      "/netlify/functions/" + route + ".mts",
    );
    assert.equal(mod.config.path, "/api/auth/" + route);
    const response = await mod.default(
      new Request(origin + mod.config.path, {
        method,
        headers: {
          origin,
          "Content-Type": "application/json",
          cookie,
          ...headers,
        },
        body:
          method === "GET"
            ? undefined
            : typeof body === "string"
              ? body
              : JSON.stringify(body),
      }),
    );
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response;
  }

  await t.test("PKCE matches RFC 7636 and uses fresh verifiers", async () => {
    const { generateVerifier, generateChallenge } = await vite.ssrLoadModule(
      "/netlify/shared/pkce.mts",
    );
    const verifier = generateVerifier();
    assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(generateVerifier(), verifier);
    assert.equal(
      generateChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  await t.test("PKCE cookie path, lifetime and security flags", async () => {
    const { setCookie, readCookie } = await vite.ssrLoadModule(
      "/netlify/shared/cookies.mts",
    );
    for (const base of [origin, localOrigin]) {
      const start = new Request(base + "/api/auth/oauth/start");
      const response = new Response(null, { status: 302 });
      setCookie(start, response, "ck_pkce", "verifier", 600);
      const [cookie] = response.headers.getSetCookie();
      assert.equal(
        cookie,
        "ck_pkce=verifier; Path=/api/auth/oauth/callback; Max-Age=600; HttpOnly; SameSite=Lax" +
          (base === origin ? "; Secure" : ""),
      );
      const callback = new Request(base + "/api/auth/oauth/callback", {
        headers: { cookie: "ck_access=access; " + cookie.split(";")[0] },
      });
      assert.equal(readCookie(callback, "ck_pkce"), "verifier");
    }
  });

  const oauthStart = await vite.ssrLoadModule(
    "/netlify/functions/oauth-start.mts",
  );
  const startUrl = localOrigin + oauthStart.config.path;

  await t.test("OAuth redirects use the approved game origin", async () => {
    assert.equal(oauthStart.config.path, "/api/auth/oauth/start");
    const { generateChallenge } = await vite.ssrLoadModule(
      "/netlify/shared/pkce.mts",
    );
    const verifiers = new Set();
    const cases = [
      [localOrigin, "google"],
      [localOrigin, "facebook"],
      [origin, "google"],
      [origin, "facebook"],
    ];

    for (const [base, provider] of cases) {
      const url = `${base}${oauthStart.config.path}?provider=${provider}`;
      for (const extra of ["", "&redirect_to=https://other.example.com"]) {
        const response = await oauthStart.default(new Request(url + extra));
        assert.equal(response.status, 302);
        assert.equal(response.headers.get("cache-control"), "no-store");
        const cookies = response.headers.getSetCookie();
        assert.equal(cookies.length, 1);
        const verifier = cookies[0].split(";")[0].slice("ck_pkce=".length);
        assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
        assert.equal(
          cookies[0],
          `ck_pkce=${verifier}; Path=/api/auth/oauth/callback; Max-Age=600; HttpOnly; SameSite=Lax` +
            (base === origin ? "; Secure" : ""),
        );
        assert.equal(verifiers.has(verifier), false);
        verifiers.add(verifier);
        const target = new URL(response.headers.get("location"));
        assert.equal(target.origin, "https://auth.example.com");
        assert.equal(target.pathname, "/auth/v1/authorize");
        assert.deepEqual(Object.fromEntries(target.searchParams), {
          provider,
          redirect_to: base + "/api/auth/oauth/callback",
          code_challenge: generateChallenge(verifier),
          code_challenge_method: "s256",
        });
        assert.ok(!target.href.includes(verifier));
      }
    }
    assert.equal(calls.length, 0);
  });

  await t.test("OAuth start rejects unapproved origins", async () => {
    for (const base of [
      "http://localhost:3000",
      "http://crayon-knight.netlify.app",
      "https://crayon-knight.netlify.app:8443",
      "https://deploy-preview-1--crayon-knight.netlify.app",
      "https://crayon-knight.netlify.app.example.com",
    ]) {
      const response = await oauthStart.default(
        new Request(base + oauthStart.config.path + "?provider=facebook", {
          headers: { origin, "x-forwarded-host": "crayon-knight.netlify.app" },
        }),
      );
      assert.equal(response.status, 400);
      assert.equal(response.headers.has("location"), false);
      assert.equal(response.headers.has("set-cookie"), false);
    }
    assert.equal(calls.length, 0);
  });

  await t.test("OAuth start rejects invalid input", async () => {
    for (const [query, method, status] of [
      ["", "GET", 400],
      ["?provider=azure", "GET", 400],
      ["?provider=google&provider=facebook", "GET", 400],
      ["?provider=google", "POST", 405],
    ]) {
      const response = await oauthStart.default(
        new Request(startUrl + query, { method }),
      );
      assert.equal(response.status, status);
      assert.equal(response.headers.has("location"), false);
      assert.equal(response.headers.has("set-cookie"), false);
    }
  });

  await t.test(
    "rejects malformed, cross-origin and wrong-method requests before fetch",
    async () => {
      const wrong = await request("signup", {}, "", {}, "GET");
      assert.equal(wrong.status, 405);
      assert.equal(wrong.headers.get("allow"), "POST");
      for (const body of [
        "{",
        "null",
        "[]",
        { email, password: "short" },
        { email: 5, password },
      ]) {
        assert.equal((await request("signup", body)).status, 400);
      }
      assert.equal(
        (await request("verify", { email, otp: 123456 })).status,
        400,
      );
      assert.equal(
        (
          await request("login", { email, password }, "", {
            origin: "https://other.example.com",
          })
        ).status,
        403,
      );
      assert.equal(
        (await request("refresh", {}, "", { "Content-Type": "text/plain" }))
          .status,
        415,
      );
      assert.equal((await request("me")).status, 401);
      assert.equal(
        (
          await request(
            "reset-password",
            { password, otpVerified: true },
            "ck_access=access",
          )
        ).status,
        401,
      );
      assert.equal(calls.length, 0);
    },
  );

  const oauthCallback = await vite.ssrLoadModule(
    "/netlify/functions/oauth-callback.mts",
  );
  const callbackUrl = origin + "/api/auth/oauth/callback";
  const verifier = "v".repeat(43);
  const pending = `ck_pkce=${verifier}; ck_access=old; ck_refresh=old`;

  async function finishOAuth(query, cookie = pending) {
    const response = await oauthCallback.default(
      new Request(callbackUrl + query, { headers: { cookie } }),
    );
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.equal(await response.text(), "");
    return response;
  }

  function assertOAuthFailure(response) {
    assert.equal(response.headers.get("location"), "/#oauth-error");
    assert.deepEqual(response.headers.getSetCookie(), [expiredPkce]);
  }

  await t.test("OAuth requires a hosted Supabase URL", async (context) => {
    const previous = process.env.SUPABASE_URL;
    context.after(() => {
      process.env.SUPABASE_URL = previous;
    });
    for (const url of [
      "",
      "invalid",
      "http://auth.example.com",
      "https://user@auth.example.com",
    ]) {
      process.env.SUPABASE_URL = url;
      const response = await oauthStart.default(
        new Request(startUrl + "?provider=google"),
      );
      assert.equal(response.status, 502);
      assert.equal(response.headers.has("location"), false);
      assert.equal(response.headers.has("set-cookie"), false);
      assertOAuthFailure(await finishOAuth("?code=one"));
    }
    assert.equal(calls.length, 0);
  });

  await t.test("OAuth denial preserves the current session", async () => {
    for (const query of [
      "?error=access_denied",
      "?error=access_denied&error_description=private",
      "?code=one&error=access_denied",
    ]) {
      const response = await finishOAuth(query);
      assert.equal(response.headers.get("location"), "/#oauth-cancelled");
      assert.deepEqual(response.headers.getSetCookie(), [expiredPkce]);
    }
    assert.equal(calls.length, 0);
  });

  await t.test("OAuth callback rejects invalid input locally", async () => {
    assert.equal(oauthCallback.config.path, "/api/auth/oauth/callback");
    const wrong = await oauthCallback.default(
      new Request(callbackUrl, { method: "POST" }),
    );
    assert.equal(wrong.status, 405);
    assert.equal(wrong.headers.get("allow"), "GET");
    for (const query of [
      "",
      "?code=",
      "?code=%20",
      "?code=one&code=two",
      "?error=server_error&error_description=private",
      "?code=one&error=invalid_request",
      "?code=one&error_code=expired",
      "?code=one&error_description=private",
    ]) {
      assertOAuthFailure(await finishOAuth(query));
    }
    for (const cookie of [
      "",
      "ck_pkce=" + verifier.slice(1),
      "ck_pkce=" + verifier + "a",
      "ck_pkce=" + verifier.slice(1) + "!",
    ]) {
      assertOAuthFailure(await finishOAuth("?code=one", cookie));
    }
    assert.equal(calls.length, 0);
  });

  await t.test("OAuth callback exchanges once and signs in", async () => {
    replies.push(json(session));
    const response = await finishOAuth(
      "?code=one&redirect_to=https://other.example.com",
    );
    assert.deepEqual(calls, [
      {
        url: "https://auth.example.com/auth/v1/token?grant_type=pkce",
        method: "POST",
        auth: null,
        key: "test",
        body: { auth_code: "one", code_verifier: verifier },
      },
    ]);
    assert.equal(response.headers.get("location"), "/");
    assert.deepEqual(response.headers.getSetCookie().sort(), [
      "ck_access=access; Path=/api; Max-Age=3600; HttpOnly; SameSite=Lax; Secure",
      expiredPkce,
      "ck_refresh=refresh; Path=/api/auth; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure",
    ]);
  });

  await t.test("Failed OAuth exchanges only expire the verifier", async () => {
    for (const reply of [
      json({ error: "invalid_grant" }, 400),
      json({ ...session, refresh_token: "" }),
      new Response("invalid JSON"),
      new Error("network failure"),
    ]) {
      const before = calls.length;
      replies.push(reply);
      assertOAuthFailure(await finishOAuth("?code=one"));
      assert.equal(calls.length, before + 1);
    }
  });

  await t.test("health fails closed on connection errors", async () => {
    const health = await vite.ssrLoadModule("/netlify/functions/health.mts");
    replies.push(new Error("simulated outage"));
    assert.equal(
      (await health.default(new Request(origin + "/health"))).status,
      502,
    );
  });

  await t.test(
    "registration preserves password, conceals duplicates and strips extra fields",
    async () => {
      replies.push(
        json(session),
        json({ error_code: "user_already_exists" }, 422),
        json({}),
      );
      const first = await request("signup", {
        email: "  " + email,
        password,
        role: "admin",
      });
      assert.equal(first.status, 200);
      assert.deepEqual(calls.at(-1), {
        url: "https://auth.example.com/auth/v1/signup",
        method: "POST",
        key: "test",
        auth: null,
        body: { email, password },
      });
      const result = await first.json();
      assert.equal(result.success, true);
      assert.deepEqual(
        await (await request("signup", { email, password })).json(),
        result,
      );
      assert.equal((await request("resend", { email })).status, 200);
      assert.deepEqual(calls.at(-1).body, { email, type: "signup" });
    },
  );

  await t.test(
    "verification, login, refresh and me return only the public player",
    async () => {
      for (const route of ["verify", "login", "refresh"]) {
        replies.push(json(session));
        const response = await request(
          route,
          { email, password, otp, type: "recovery" },
          "ck_refresh=old",
        );
        assert.deepEqual(await response.json(), {
          success: true,
          user: { id: "player", email },
        });
        const cookies = response.headers.getSetCookie();
        assert.equal(cookies.length, 2);
        assert.match(
          cookies[0],
          /^ck_access=access; Path=\/api; Max-Age=3600;/,
        );
        assert.match(cookies[1], /^ck_refresh=refresh; Path=\/api\/auth;/);
        for (const cookie of cookies)
          assert.match(cookie, /HttpOnly; SameSite=Lax; Secure/);
        if (route === "verify")
          assert.deepEqual(calls.at(-1).body, {
            email,
            token: otp,
            type: "signup",
          });
        if (route === "login")
          assert.match(calls.at(-1).url, /grant_type=password$/);
        if (route === "refresh")
          assert.deepEqual(calls.at(-1).body, { refresh_token: "old" });
      }
      replies.push(json(session.user));
      const me = await request("me", {}, "ck_access=access");
      assert.equal(calls.at(-1).auth, "Bearer access");
      assert.deepEqual(await me.json(), {
        success: true,
        user: { id: "player", email },
      });
    },
  );

  await t.test(
    "only an invalid refresh clears cookies, outages and rate limits allow retry",
    async () => {
      replies.push(
        json({ msg: "sensitive" }, 400),
        json({}, 503),
        new Response(null, { status: 429, headers: { "Retry-After": "30" } }),
        new Error("network"),
      );
      const missing = await request("refresh");
      const invalid = await request("refresh", {}, "ck_refresh=invalid");
      for (const result of [missing, invalid]) {
        assert.equal(result.status, 401);
        const cookies = result.headers.getSetCookie();
        assert.deepEqual(
          cookies.map((c) => c.split("=")[0]),
          ["ck_access", "ck_refresh"],
        );
        for (const cookie of cookies) assert.match(cookie, /Max-Age=0/);
      }
      assert.doesNotMatch(await invalid.text(), /sensitive/);
      const unavailable = await request("refresh", {}, "ck_refresh=valid");
      assert.equal(unavailable.status, 502);
      assert.equal(unavailable.headers.has("set-cookie"), false);
      const limited = await request("resend", { email });
      assert.equal(limited.status, 429);
      assert.equal(limited.headers.get("retry-after"), "30");
      assert.equal((await request("login", { email, password })).status, 502);
    },
  );

  await t.test(
    "logout revokes the local session and always removes browser cookies",
    async () => {
      replies.push(new Response(null, { status: 204 }), new Error("offline"));
      const success = await request("logout", {}, "ck_access=access");
      assert.equal(success.status, 200);
      assert.match(calls.at(-1).url, /logout\?scope=local$/);
      assert.equal(calls.at(-1).auth, "Bearer access");
      const offline = await request("logout", {}, "ck_access=access");
      assert.equal(offline.status, 502);
      replies.push(
        json({}, 401),
        json(session),
        new Response(null, { status: 204 }),
      );
      const expired = await request(
        "logout",
        {},
        "ck_access=expired; ck_refresh=valid",
      );
      assert.equal(expired.status, 200);
      assert.equal(calls.at(-1).auth, "Bearer access");
      assert.deepEqual(calls.at(-2).body, { refresh_token: "valid" });
      for (const response of [success, offline, expired]) {
        const cookies = response.headers.getSetCookie();
        assert.ok(cookies.includes(expiredPkce));
        assert.equal(cookies.length, 4);
        for (const cookie of cookies) assert.match(cookie, /Max-Age=0;/);
      }
    },
  );

  await t.test(
    "recovery is separate, requires OTP, consumes a grant once, then signs out",
    async () => {
      replies.push(
        json({}),
        json({}, 400),
        json(session),
        json(true),
        json(true),
        json(session.user),
        new Response(null, { status: 204 }),
        json(false),
      );
      assert.equal((await request("forgot-password", { email })).status, 200);
      assert.match(calls.at(-1).url, /\/recover$/);
      const invalid = await request("verify-recovery", { email, otp });
      assert.equal(invalid.status, 401);
      assert.equal(invalid.headers.has("set-cookie"), false);
      const verified = await request("verify-recovery", { email, otp });
      assert.deepEqual(calls.at(-2).body, {
        email,
        token: otp,
        type: "recovery",
      });
      assert.match(calls.at(-1).url, /rpc\/issue_ck_recovery$/);
      const { nonce } = calls.at(-1).body;
      const cookies = verified.headers.getSetCookie();
      assert.equal(cookies.length, 1);
      assert.match(
        cookies[0],
        /^ck_recovery=.*; Path=\/api\/auth\/reset-password; Max-Age=300; HttpOnly/,
      );
      const cookie = cookies[0].split(";")[0];
      assert.equal((await request("me", {}, cookie)).status, 401);
      assert.equal(
        (await request("reset-password", { password: "weak" }, cookie)).status,
        400,
      );
      const changed = await request("reset-password", { password }, cookie);
      assert.equal(changed.status, 200);
      assert.ok(changed.headers.getSetCookie().includes(expiredPkce));
      assert.match(calls.at(-3).url, /rpc\/consume_ck_recovery$/);
      assert.deepEqual(calls.at(-3).body, { nonce });
      assert.equal(calls.at(-2).method, "PUT");
      assert.equal(calls.at(-2).auth, "Bearer access");
      assert.deepEqual(calls.at(-2).body, { password });
      assert.match(calls.at(-1).url, /logout\?scope=global$/);
      assert.equal(
        (await request("reset-password", { password }, cookie)).status,
        401,
      );
      assert.equal(calls.filter((c) => c.method === "PUT").length, 1);
    },
  );
  assert.equal(replies.length, 0);
});
