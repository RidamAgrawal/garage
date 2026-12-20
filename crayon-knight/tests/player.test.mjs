import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

const origin = "http://localhost:8888";
const db = "https://db.example.test";
const env = process.env;

let vite;

before(async () => {
  vite = await createServer({
    server: {
      middlewareMode: true,
      ws: false,
      watch: null,
    },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
  });

  process.env = {
    ...env,
    SUPABASE_URL: db,
    SUPABASE_PUBLISHABLE_KEY: "test",
  };
});

after(async () => {
  process.env = env;
  await vite?.close();
});

function check(name, route, options) {
  test(name, async (t) => {
    const { body, status = 200, expected, steps = [], headers } = options;

    const file = "player-" + route.replace("/", "-");

    const mod = await vite.ssrLoadModule("/netlify/functions/" + file + ".mts");

    assert.equal(mod.config.path, "/api/player/" + route);

    const calls = [];

    t.mock.method(globalThis, "fetch", async (url, init) => {
      const step = steps[calls.length];
      calls.push({ url, ...init });
      return step?.[1];
    });

    const res = await mod.default(
      new Request(origin + mod.config.path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          origin,
          cookie: "ck_access=access",
          "Content-Type": "application/json",
          ...(route === "score" ? { "X-Run-Owner": uid } : {}),
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );

    assert.equal(res.status, status);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("set-cookie"), null);
    assert.equal(calls.length, steps.length);

    const json = await res.json();

    if (status === 200) {
      assert.deepEqual(json, { success: true, ...expected });
    } else {
      assert.equal(json.success, false);
    }

    if (options.message) {
      assert.equal(json.message, options.message);
    }

    if (status === 429) {
      assert.equal(res.headers.get("retry-after"), "10");
    }

    const profile = route.startsWith("profile");
    const table = profile ? "ck_player_profiles" : "ck_player_saves";

    const columns = profile
      ? "user_id,username,avatar_id"
      : "user_id,high_score,updated_at";

    for (const [i, call] of calls.entries()) {
      const [method, , data] = steps[i];

      assert.equal(call.headers.get("Authorization"), "Bearer access");
      assert.equal(call.headers.get("apikey"), "test");
      assert.deepEqual(call.body && JSON.parse(call.body), data);

      if (method === "AUTH") {
        assert.equal(call.url, db + "/auth/v1/user");
        assert.equal(call.method, "GET");
        continue;
      }

      const suffix =
        method === "GET"
          ? "?select=" + columns + "&limit=1"
          : method === "PATCH"
            ? "?user_id=eq." + uid
            : "";

      assert.equal(call.url, db + "/rest/v1/" + table + suffix);
      assert.equal(call.method, method);

      if (profile && method !== "GET") {
        assert.equal(call.headers.get("Prefer"), "return=representation");
      }
    }
  });
}

const uid = "11111111-1111-4111-8111-111111111111";
const otherUid = "22222222-2222-4222-8222-222222222222";
const updatedAt = "2026-01-01T00:00:00Z";

const profile = {
  username: "Knight_1",
  avatarId: 7,
};

const fields = {
  username: "Knight_1",
  avatar_id: 7,
};

const row = { user_id: uid, ...fields };

const get = (rows) => ["GET", Response.json(rows)];

const verify = (id = uid) => [
  "AUTH",
  Response.json({ id, email: "knight@example.test" }),
];

const best = (n, id = uid) =>
  get([
    {
      user_id: id,
      high_score: n,
      updated_at: updatedAt,
    },
  ]);

const saved = (highScore) => ({
  save: { highScore, updatedAt },
});

const post = ["POST", new Response(null, { status: 201 }), { high_score: 100 }];

const patch = () => [
  "PATCH",
  new Response(null, { status: 204 }),
  { high_score: 100 },
];

const score = { score: 100 };

for (const [route, body] of [
  ["profile"],
  ["profile/update", profile],
  ["save"],
  ["score", score],
]) {
  check(route + " requires login", route, {
    body,
    headers: { cookie: "" },
    status: 401,
  });

  check(route + " rejects wrong method", route, {
    body: body ? undefined : {},
    status: 405,
  });

  if (body) {
    check(route + " rejects cross-site POST", route, {
      body,
      headers: { origin: "https://other.example" },
      status: 403,
    });
  }
}

check("no profile", "profile", {
  steps: [get([])],
  expected: { profile: null },
});

check("read profile", "profile", {
  steps: [get([row])],
  expected: { profile },
});

check("create profile", "profile/update", {
  body: profile,
  expected: { profile },
  steps: [get([]), ["POST", Response.json([row], { status: 201 }), fields]],
});

check("update avatar", "profile/update", {
  body: profile,
  expected: { profile },
  steps: [
    get([{ ...row, avatar_id: 1 }]),
    ["PATCH", Response.json([row]), fields],
  ],
});

check("taken username", "profile/update", {
  body: profile,
  status: 409,
  message: "Username already taken.",
  steps: [
    get([]),
    [
      "POST",
      Response.json(
        {
          code: "23505",
          message: 'duplicate key violates "ck_username_unique"',
        },
        { status: 409 },
      ),
      fields,
    ],
  ],
});

check("invalid name", "profile/update", {
  body: { ...profile, username: "x" },
  status: 400,
});

check("invalid avatar", "profile/update", {
  body: { ...profile, avatarId: 29 },
  status: 400,
});

check("no save", "save", {
  steps: [get([])],
  expected: { save: null },
});

check("read score", "save", {
  steps: [best(0)],
  expected: saved(0),
});

check("reject missing run owner before contacting Supabase", "score", {
  body: score,
  headers: { "X-Run-Owner": "" },
  status: 400,
  message: "Missing run owner",
});

check("reject a changed cookie account before any save table access", "score", {
  body: score,
  steps: [verify(otherUid)],
  status: 409,
  message: "Session changed",
});

check("reject an invalid session response", "score", {
  body: score,
  steps: [["AUTH", Response.json({})]],
  status: 502,
});

for (const [status, expected] of [
  [401, 401],
  [500, 502],
]) {
  check("score verification failure " + status, "score", {
    body: score,
    steps: [["AUTH", new Response(null, { status })]],
    status: expected,
  });
}

check("never patch a save returned for another user", "score", {
  body: score,
  steps: [verify(), best(50, otherUid)],
  status: 502,
  message: "Invalid cloud save",
});

check("reject a different owner on the confirmation read", "score", {
  body: score,
  steps: [verify(), best(50), patch(), best(120, otherUid)],
  status: 502,
  message: "Invalid cloud save",
});

check("first score", "score", {
  body: score,
  steps: [verify(), get([]), post, best(100)],
  expected: saved(100),
});

check("higher score", "score", {
  body: score,
  steps: [verify(), best(50), patch(), best(100)],
  expected: saved(100),
});

for (const n of [100, 150]) {
  check("keep best " + n, "score", {
    body: score,
    steps: [verify(), best(n)],
    expected: saved(n),
  });
}

check("another tab inserts first", "score", {
  body: score,
  expected: saved(100),
  steps: [
    verify(),
    get([]),
    [
      "POST",
      Response.json({ code: "23505" }, { status: 409 }),
      { high_score: 100 },
    ],
    best(60),
    patch(),
    best(100),
  ],
});

check("another device wins", "score", {
  body: score,
  steps: [verify(), best(50), patch(), best(200)],
  expected: saved(200),
});

check("cannot confirm write", "score", {
  body: score,
  steps: [verify(), best(50), patch(), best(50)],
  status: 502,
});

for (const value of [-1, 1.5, "100", 2147483648]) {
  check("reject " + JSON.stringify(value), "score", {
    body: { score: value },
    status: 400,
  });
}

check("reject supplied user ID", "score", {
  body: { ...score, user_id: uid },
  status: 400,
});

for (const [upstream, status] of [
  [401, 401],
  [403, 403],
  [404, 502],
  [500, 502],
]) {
  check("Supabase " + upstream, "save", {
    steps: [["GET", new Response(null, { status: upstream })]],
    status,
  });
}

check("malformed save", "save", {
  steps: [best(-1)],
  status: 502,
});

check("rate limited", "save", {
  steps: [
    [
      "GET",
      new Response(null, {
        status: 429,
        headers: { "Retry-After": "10" },
      }),
    ],
  ],
  status: 429,
});
