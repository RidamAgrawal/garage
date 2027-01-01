import { on, once } from "node:events";
import { readFileSync } from "node:fs";
import { Miniflare } from "miniflare";

export function startLocal({
  expireInvites = false,
  expireTickets = false,
  loadTimeoutMs,
  gameOrigin = "http://localhost:8888",
} = {}) {
  const key = crypto.randomUUID();
  const config = {
    name: "local",
    compatibilityDate: "2026-03-01",
    compatibilityFlags: ["web_socket_auto_reply_to_close"],
    manifest: {
      mainModule: "room.js",
      modules: {
        "protocol.js": {
          type: "esm",
          contents: readFileSync(
            new URL("out/protocol.js", import.meta.url),
            "utf8",
          ),
        },
        "room.js": {
          type: "esm",
          contents: readFileSync(
            new URL("out/room.js", import.meta.url),
            "utf8",
          ),
        },
      },
    },
    env: {
      ROOM_SERVICE_SECRET: { type: "text", value: key },
      GAME_ORIGIN: { type: "text", value: gameOrigin },
      ROOMS: { type: "durable-object", worker: "local", exportName: "Room" },
      LIMITS: {
        type: "durable-object",
        worker: "local",
        exportName: "AttemptLimit",
      },
      ...(expireInvites && { INVITE_TTL_MS: { type: "json", value: 0 } }),
      ...(expireTickets && { TICKET_TTL_MS: { type: "json", value: 0 } }),
      ...(loadTimeoutMs && {
        LOAD_TIMEOUT_MS: { type: "json", value: loadTimeoutMs },
      }),
    },
    exports: {
      Room: { type: "durable-object", storage: "sqlite" },
      AttemptLimit: { type: "durable-object", storage: "sqlite" },
    },
  };
  const runtime = new Miniflare({ host: "127.0.0.1", workers: [{ config }] });

  async function reserve(accountId, invite, ip = "127.0.0.1") {
    const path = invite === undefined ? "/create" : "/join";
    const response = await runtime.dispatchFetch("http://localhost" + path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accountId,
        username: accountId,
        avatarId: 1,
        code: invite?.trim().toUpperCase(),
        ip,
      }),
    });
    if (!response.ok)
      return { status: response.status, error: await response.text() };
    return response.json();
  }

  async function open(grant, origin = gameOrigin) {
    const path = grant.socketUrl
      ? new URL(grant.socketUrl).pathname
      : "/socket/" + grant.socketId;
    const response = await runtime.dispatchFetch("http://localhost" + path, {
      headers: { Upgrade: "websocket", ...(origin && { Origin: origin }) },
    });
    const socket = response.webSocket;
    if (!socket)
      return { status: response.status, error: await response.text() };
    const messages = on(socket, "message");
    socket.accept();
    return {
      socket,
      send: (message) => socket.send(JSON.stringify(message)),
      async next() {
        const { value } = await messages.next();
        return JSON.parse(value[0].data);
      },
    };
  }
  async function claim(grant, protocolVersion = 6, generatorVersion = 1) {
    const client = await open(grant);
    if (!client.socket) return client;
    const first = Promise.race([
      once(client.socket, "message").then(() => client),
      once(client.socket, "close").then(([evt]) => ({
        closeCode: evt.code,
        error: evt.reason,
      })),
    ]);
    client.send({
      type: "room.auth",
      ticket: grant.ticket,
      protocolVersion,
      generatorVersion,
    });
    return first;
  }
  async function connect(account, invite) {
    const grant = await reserve(account, invite);
    return grant.error ? grant : claim(grant);
  }
  return {
    connect,
    reserve,
    open,
    claim,
    key,
    ready: runtime.ready,
    stop: () => runtime.dispose(),
  };
}
