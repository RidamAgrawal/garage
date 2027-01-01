import { networkInterfaces } from "node:os";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { startLocal } from "./local.mjs";

// Isolated Wi-Fi playtest. Serve the compiled game only, with disposable players.
const addresses = Object.entries(networkInterfaces()).flatMap(
  ([name, addresses]) =>
    addresses
      .filter(
        (a) =>
          a.family === "IPv4" &&
          !a.internal &&
          /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
      )
      .map((a) => ({ name, ip: a.address })),
);
const host =
  process.argv[2] ||
  addresses.find((a) => /wi-?fi|wlan/i.test(a.name))?.ip ||
  addresses[0]?.ip;
if (host !== "127.0.0.1" && !addresses.some((a) => a.ip === host))
  throw new Error(
    "Choose a private IPv4 address on this PC. Run npm --prefix rooms run lan -- <IPv4>.",
  );
const port = 8888;
const origin = `http://${host}:${port}`;
const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const options = {
  root,
  mode: "lan",
  build: { outDir: "rooms/out/lan" },
  logLevel: "warn",
};
await build(options);
const service = startLocal({ gameOrigin: origin });
try {
  const worker = await service.ready;
  const server = await preview({
    ...options,
    preview: {
      host,
      port,
      strictPort: true,
      open: false,
      cors: false,
      proxy: {
        "^/socket/[a-f0-9]{64}$": {
          target: worker.origin,
          ws: true,
          changeOrigin: true,
        },
      },
    },
    plugins: [
      {
        name: "local-playtest",
        configurePreviewServer(site) {
          site.middlewares.use(handleRequest);
        },
      },
    ],
  });
  console.log(
    `\nLAN playtest ready at ${origin}\nOpen this exact URL on each device. Temporary players only. Use trusted Wi-Fi. Ctrl+C to stop.\n`,
  );
  await new Promise((resolve) => server.httpServer.once("close", resolve));
} finally {
  await service.stop();
}

async function handleRequest(req, res, next) {
  if (
    req.headers.host !== host + ":" + port ||
    (req.headers.origin && req.headers.origin !== origin)
  ) {
    res.writeHead(403).end();
    return;
  }
  const path = req.url.split("?")[0];
  if (!path.startsWith("/api/")) return next();
  const reply = (status, body) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(body));
  };
  try {
    let id = /(?:^|; *)ck_lan=(LAN_[a-f0-9]{12})(?:;|$)/.exec(
      req.headers.cookie ?? "",
    )?.[1];
    if (req.method === "GET" && path === "/api/auth/me") {
      if (!id) {
        id = "LAN_" + randomBytes(6).toString("hex");
        res.setHeader(
          "Set-Cookie",
          `ck_lan=${id}; HttpOnly; Path=/api; SameSite=Strict`,
        );
      }
      return reply(200, {
        success: true,
        user: { id, email: id + "@example.test" },
      });
    }
    if (!id)
      return reply(401, {
        success: false,
        message: "Reload to join this Wi-Fi test.",
      });
    if (req.method === "GET" && path === "/api/player/profile")
      return reply(200, {
        success: true,
        profile: { username: id, avatarId: 1 },
      });
    if (
      req.method !== "POST" ||
      !["/api/rooms/create", "/api/rooms/join"].includes(path)
    )
      return reply(404, {
        success: false,
        message: "Unavailable in LAN test mode.",
      });
    if (
      req.headers.origin !== origin ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return reply(403, { success: false });
    let text = "";
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 256) return reply(413, { success: false });
    }
    const code = path.endsWith("/join") ? JSON.parse(text)?.code : undefined;
    if (
      path.endsWith("/join") &&
      (typeof code !== "string" || !/^[A-HJ-NP-Z2-9]{8}$/.test(code))
    )
      return reply(400, { success: false, message: "Invalid invite code." });
    const grant = await service.reserve(id, code, req.socket.remoteAddress);
    if (grant.error)
      return reply(grant.status, {
        success: false,
        message:
          grant.error === "room_full"
            ? "Room is full."
            : grant.error === "already_joined"
              ? "Use another browser or device."
              : "Cannot join this room. Check the code or try again.",
      });
    const { roomId, role, ticket, expiresAt, socketId } = grant;
    reply(200, {
      success: true,
      code: grant.code,
      roomId,
      role,
      ticket,
      expiresAt,
      socketUrl: `ws://${host}:${port}/socket/${socketId}`,
    });
  } catch {
    reply(400, { success: false, message: "Invalid LAN request." });
  }
}
