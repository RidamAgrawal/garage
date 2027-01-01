import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { build, createServer, normalizePath } from "vite";

test("production includes only registered runtime assets and requires every file", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crayon-knight-assets-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  const {
    AnimationAssets,
    WARRIOR_PREFIX,
    AVATARS,
    TILESET_IMAGES,
    TILEMAPS,
    MEDIEVAL_SHARP_FONT,
  } = await vite.ssrLoadModule("/src/constants/AssetKeys.ts");
  assert.deepEqual(WARRIOR_PREFIX, {
    host: "warrior",
    guest: "warrior-red",
    guest2: "warrior-purple",
    guest3: "warrior-yellow",
    guest4: "warrior-black",
  });
  for (const color of ["Blue", "Red", "Purple", "Yellow", "Black"]) {
    const prefix =
      color === "Blue" ? "warrior" : `warrior-${color.toLowerCase()}`;
    for (const action of ["idle", "run", "attack", "attack2", "defend"]) {
      const asset = AnimationAssets[`${prefix}-${action}`];
      assert.ok(
        asset.path.startsWith(`assets/characters/Player/Warrior/${color}/`),
      );
      assert.equal(
        asset.path.includes("Without_Shield"),
        color === "Blue" && action !== "defend",
      );
    }
  }
  assert.equal(AVATARS.length, 28);
  for (const [i, avatar] of AVATARS.entries()) {
    const n = String(i + 1).padStart(2, "0");
    assert.equal(avatar.id, i + 1);
    assert.equal(avatar.key, `avatar_${n}`);
    assert.equal(
      avatar.path,
      `assets/UI Elements/Human Avatars/Avatars_${n}.png`,
    );
    assert.deepEqual(
      TILESET_IMAGES.filter((a) => a.key === avatar.key),
      [avatar],
    );
  }
  const expected = new Set([
    ...[...Object.values(AnimationAssets), ...TILESET_IMAGES, ...TILEMAPS].map(
      (asset) => asset.path,
    ),
    ...Object.values(MEDIEVAL_SHARP_FONT),
    "assets/UI Elements/Human Avatars/Game_Icon.png",
  ]);

  // Exercise the real build without needing licensed artwork in the test checkout.
  writeFileSync(
    join(root, "index.html"),
    "<head><title>Asset test</title></head>",
  );
  const key = "GOOGLE_SITE_VERIFICATION";
  const previous = process.env[key];
  delete process.env[key];
  t.after(() => {
    if (previous !== undefined) process.env[key] = previous;
  });
  const env = join(root, ".env.production.local");
  writeFileSync(env, key + "=test_ownership-123");
  const pages = ["about.html", "privacy.html", "data-deletion.html"];
  mkdirSync(join(root, "src"));
  for (const file of [
    ...pages,
    "src/info.css",
    "src/valley.svg",
    "src/turf.svg",
  ]) {
    copyFileSync(file, join(root, file));
  }
  for (const name of [
    ...expected,
    "assets/unused.png",
    "assets/source.aseprite",
    "map/firstMap.json.backup",
  ]) {
    const file = join(root, "public", name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "fixture");
  }
  const bundle = () =>
    build({
      root,
      configFile: resolve("vite.config.ts"),
      logLevel: "silent",
      plugins: [
        {
          name: "fixture-entry-points",
          config(config) {
            // Rollup resolves entry points from cwd, not the fixture root.
            const options = config.build.rollupOptions;
            options.input = options.input.map((page) => join(root, page));
          },
        },
      ],
      build: { rollupOptions: { output: { manualChunks: () => undefined } } },
    });
  const out = join(root, "dist/crayon-knight");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "stale.ase"), "from a previous build");
  await bundle();
  const home = () => readFileSync(join(out, "index.html"), "utf8");
  assert.match(
    home(),
    /<head>.*<meta name="google-site-verification" content="test_ownership-123">.*<\/head>/s,
  );
  const files = readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      normalizePath(relative(out, join(entry.parentPath, entry.name))),
    );
  const styles = files.filter((name) =>
    /^assets\/info-[\w-]+\.css$/.test(name),
  );
  const art = files.filter((name) =>
    /^assets\/(valley|turf)-[\w-]+\.svg$/.test(name),
  );
  assert.equal(styles.length, 1);
  assert.equal(art.length, 2);
  assert.deepEqual(
    new Set(files),
    new Set(["index.html", ...pages, ...styles, ...art, ...expected]),
  );
  for (const page of pages) {
    const html = readFileSync(join(out, page), "utf8");
    assert.ok(html.includes(styles[0]));
    assert.ok(
      html.includes(`href="/${page.slice(0, -5)}" aria-current="page"`),
    );
    assert.match(html, /href="\/privacy"/);
    assert.match(html, /href="\/data-deletion/);
    assert.doesNotMatch(html, /<script|google-site-verification/);
  }
  const deletion = readFileSync(join(out, "data-deletion.html"), "utf8");
  assert.match(
    deletion,
    /<form[^>]*name="privacy-requests"[^>]*method="post"[^>]*data-netlify="true"/,
  );
  assert.match(deletion, /netlify-honeypot="website"/);
  assert.match(deletion, /<input[^>]*type="email"[^>]*required/);
  assert.match(deletion, /<select[^>]*name="reason"[^>]*required/);

  writeFileSync(env, key + "=<meta>");
  await assert.rejects(bundle, /verification tag's content/);
  rmSync(env);
  await bundle();
  assert.doesNotMatch(home(), /google-site-verification/);
  rmSync(join(root, "public/assets/UI Elements/Icons/Icon_20.png"));
  await assert.rejects(bundle, /Icon_20\.png/);
});
