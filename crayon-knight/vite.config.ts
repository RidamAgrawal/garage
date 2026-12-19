import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv, normalizePath } from "vite";
import {
  AnimationAssets,
  MEDIEVAL_SHARP_FONT,
  TILEMAPS,
  TILESET_IMAGES,
} from "./src/constants/AssetKeys";

/**
 * Vite Configuration
 * Build tool setup for the game.
 */
export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "google-site-verification",
      apply: "build",
      transformIndexHtml(_html, { path: page, filename }) {
        if (page !== "/index.html") return;
        const key = "GOOGLE_SITE_VERIFICATION";
        const token = loadEnv("production", path.dirname(filename), key)[
          key
        ]?.trim();
        if (!token) return;
        if (!/^[A-Za-z0-9_-]+$/.test(token)) {
          throw new Error(
            "Use only the Google verification tag's content value.",
          );
        }
        return [
          {
            tag: "meta",
            attrs: { name: "google-site-verification", content: token },
            injectTo: "head",
          },
        ];
      },
    },
    {
      name: "crayon-knight-assets",
      apply: "build",
      buildStart() {
        // public/ also contains licensed source art and editor backups.
        const root = realpathSync(this.environment.config.publicDir);
        const files = new Set([
          ...Object.values(AnimationAssets).map((asset) => asset.path),
          ...TILESET_IMAGES.map((image) => image.path),
          ...TILEMAPS.map((map) => map.path),
          ...Object.values(MEDIEVAL_SHARP_FONT),
          "assets/UI Elements/Human Avatars/Game_Icon.png",
        ]);
        for (const fileName of files) {
          const file = realpathSync(path.resolve(root, fileName));
          if (
            !/^(assets\/.+\.(png|xml)|map\/.+\.json)$/.test(fileName) ||
            normalizePath(path.relative(root, file)) !== fileName
          ) {
            this.error(`Unsafe game asset path: ${fileName}`);
          }
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(file),
          });
        }
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 3000,
    open: true,
  },
  build: {
    target: "es2022",
    outDir: "dist/crayon-knight",
    copyPublicDir: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: ["index.html", "about.html", "privacy.html", "data-deletion.html"],
      output: {
        manualChunks: {
          phaser: ["phaser"],
        },
      },
    },
  },
});
