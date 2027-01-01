import {
  PROTOCOL_VERSION,
  ROLES,
  validInput,
  validSnapshot,
  type Role,
  type Controls,
  type Snapshot,
} from "./protocol.js";
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CHAT_LIMIT = 5;
const CHAT_WINDOW_MS = 10_000;
const GENERATOR_VERSION = 1;
const SPAWN_SEARCH_RADIUS = 96;
const WORLD_LOAD_TIMEOUT_MS = 20_000;

function readSpawnTile(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    !("tx" in value) ||
    !("ty" in value)
  )
    return;
  const { tx, ty } = value;
  if (
    typeof tx === "number" &&
    Number.isInteger(tx) &&
    typeof ty === "number" &&
    Number.isInteger(ty) &&
    Math.max(Math.abs(tx), Math.abs(ty)) <= SPAWN_SEARCH_RADIUS
  )
    return { tx, ty };
}

function readSpawns(value: unknown, seats: Seat[]) {
  if (!value || typeof value !== "object") return;
  const result: Partial<Record<Role, { tx: number; ty: number }>> = {};
  const seen = new Set<string>();
  for (const { role } of seats) {
    const point = readSpawnTile((value as Record<string, unknown>)[role]);
    if (!point || seen.has(`${point.tx},${point.ty}`)) return;
    if (
      seen.size &&
      !Object.values(result).some(
        (p) => Math.abs(p.tx - point.tx) + Math.abs(p.ty - point.ty) === 1,
      )
    )
      return;
    seen.add(`${point.tx},${point.ty}`);
    result[role] = point;
  }
  return result;
}

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function validUsername(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_]{3,20}$/.test(value);
}

function validAvatarId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 28
  );
}

type Env = {
  ROOMS: DurableObjectNamespace;
  LIMITS: DurableObjectNamespace;
  ROOM_SERVICE_SECRET: string;
  GAME_ORIGIN: string;
};

// One counter per account or network across all rooms, including failed joins.
export class AttemptLimit implements DurableObject {
  private attempts = 0;

  fetch(request: Request): Response {
    const limit = new URL(request.url).pathname === "/account" ? 10 : 30;
    if (this.attempts >= limit) {
      return new Response(null, {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    }
    this.attempts++;
    setTimeout(() => this.attempts--, 60_000);
    return new Response(null, { status: 204 });
  }
}

function checkLimit(
  env: Env,
  kind: "account" | "network" | "socket",
  key: string,
) {
  return env.LIMITS.getByName(kind + ":" + key).fetch("https://limit/" + kind);
}

async function upgrade(request: Request, url: URL, env: Env, socketId: string) {
  const local =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const origin = request.headers.get("Origin");
  if (
    !origin ||
    origin === "null" ||
    origin !== env.GAME_ORIGIN ||
    (!local && (url.protocol !== "https:" || !origin.startsWith("https://")))
  ) {
    return new Response(null, { status: 403 });
  }
  if (
    request.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
    url.search
  ) {
    return new Response(null, { status: 400 });
  }
  const ip = local ? "loopback" : request.headers.get("CF-Connecting-IP");
  if (!ip) return new Response(null, { status: 403 });
  const limit = await checkLimit(env, "socket", ip);
  if (!limit.ok) return limit;
  let id;
  try {
    id = env.ROOMS.idFromString(socketId);
  } catch {
    return new Response(null, { status: 404 });
  }
  return env.ROOMS.get(id).fetch("https://room/socket", {
    headers: { Upgrade: "websocket" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const socket = /^\/socket\/([a-f0-9]{64})$/.exec(path);
    if (request.method === "GET" && socket)
      return upgrade(request, url, env, socket[1]);
    if (request.method !== "POST" || (path !== "/create" && path !== "/join")) {
      return new Response(null, { status: 404 });
    }
    const secret = env.ROOM_SERVICE_SECRET;
    if (!secret || secret.length < 32)
      return new Response(null, { status: 503 });
    const encoder = new TextEncoder();
    const expected = encoder.encode("Bearer " + secret);
    const actual = encoder.encode(request.headers.get("Authorization") ?? "");
    if (
      expected.length !== actual.length ||
      !crypto.subtle.timingSafeEqual(expected, actual)
    ) {
      return new Response(null, { status: 401 });
    }
    const input = await request
      .json<Record<string, unknown>>()
      .catch(() => null);
    const account = input?.accountId;
    const code = input?.code;
    const ip = input?.ip;
    const username = input?.username;
    const avatarId = input?.avatarId;
    if (
      typeof ip !== "string" ||
      !/^[0-9a-fA-F:.]{2,45}$/.test(ip) ||
      typeof account !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(account) ||
      !validUsername(username) ||
      !validAvatarId(avatarId) ||
      (path === "/create" && code !== undefined) ||
      (path === "/join" &&
        (typeof code !== "string" || !/^[A-HJ-NP-Z2-9]{8}$/.test(code)))
    ) {
      return new Response("bad_request", { status: 400 });
    }
    const network = await checkLimit(env, "network", ip);
    if (!network.ok) return network;
    const user = await checkLimit(env, "account", account);
    if (!user.ok) return user;
    for (let attempt = 0; attempt < 3; attempt++) {
      const name = typeof code === "string" ? code : newCode();
      const response = await env.ROOMS.getByName(name).fetch(
        "https://room" + path,
        {
          method: "POST",
          headers: {
            "X-Account": account,
            "X-Code": name,
            "X-Username": username,
            "X-Avatar-Id": String(avatarId),
          },
        },
      );
      if (path === "/join" || response.status !== 409) return response;
    }
    return new Response("try_again", { status: 503 });
  },
};

type Seat = {
  role: Role;
  windowStart: number;
  frames: number;
  lastSeq: number;
  lastJump: number;
  account: string;
  ticket?: string;
  deadline: number;
  socket?: WebSocket;
  messages: number;
  username: string;
  avatarId: number;
  ready: boolean;
  lastChatId: number;
  chatMessages: number;
  seatId: string;
  worldReady: boolean;
};
type RoomPhase = "lobby" | "loading" | "playing";
type Lobby = {
  host: Seat;
  guests: Seat[];
  roomId: string;
  seed: number;
  code: string;
  expiresAt: number;
  sequence: number;
  phase: RoomPhase;
  loadingTimer: number | null;
  runId?: string;
  spawns?: ReturnType<typeof readSpawns>;
};

function members(room: Lobby) {
  return [room.host, ...room.guests];
}

export class Room implements DurableObject {
  private lobby?: Lobby;
  private readonly inviteLifetime: number;
  private readonly ticketLifetime: number;
  private readonly loadTimeout: number;
  private readonly socketId: string;
  private pending = 0;

  constructor(
    state: DurableObjectState,
    env: {
      INVITE_TTL_MS?: number;
      TICKET_TTL_MS?: number;
      LOAD_TIMEOUT_MS?: number;
    },
  ) {
    this.socketId = state.id.toString();
    this.inviteLifetime = env.INVITE_TTL_MS ?? 5 * 60_000;
    this.ticketLifetime = env.TICKET_TTL_MS ?? 30_000;
    this.loadTimeout = env.LOAD_TIMEOUT_MS ?? WORLD_LOAD_TIMEOUT_MS;
  }

  fetch(request: Request): Response {
    const action = new URL(request.url).pathname;
    for (const seat of this.lobby ? members(this.lobby) : []) {
      if (seat?.ticket && Date.now() >= seat.deadline) this.leave(seat);
    }
    if (action === "/socket" && request.headers.get("Upgrade") === "websocket")
      return this.openSocket();
    const account = request.headers.get("X-Account");
    const code = request.headers.get("X-Code");
    const username = request.headers.get("X-Username");
    const avatarId = Number(request.headers.get("X-Avatar-Id"));
    if (
      !account ||
      !code ||
      !validUsername(username) ||
      !validAvatarId(avatarId) ||
      request.method !== "POST"
    ) {
      return new Response("bad_request", { status: 400 });
    }
    const room = this.lobby;
    if (action === "/create") {
      if (room) return new Response("code_taken", { status: 409 });
    } else if (action === "/join") {
      if (
        !room ||
        room.phase !== "lobby" ||
        room.code !== code ||
        Date.now() >= room.expiresAt
      ) {
        return new Response("invalid_or_expired", { status: 404 });
      }
      if (members(room).some((seat) => seat.account === account)) {
        return new Response("already_joined", { status: 409 });
      }
    } else {
      return new Response("unknown_action", { status: 404 });
    }

    // No await between checking and claiming the seat in this room's object.
    const ticket = crypto.randomUUID();
    const deadline = Date.now() + this.ticketLifetime;
    const role = room
      ? ROLES.find(
          (r) => r !== "host" && !room.guests.some((s) => s.role === r),
        )
      : "host";
    if (!role) return new Response("room_full", { status: 409 });
    const seat: Seat = {
      role,
      windowStart: 0,
      frames: 0,
      lastSeq: 0,
      lastJump: 0,
      account,
      username,
      avatarId,
      ticket,
      deadline,
      messages: 0,
      ready: false,
      lastChatId: 0,
      chatMessages: 0,
      seatId: crypto.randomUUID(),
      worldReady: false,
    };
    if (room) {
      room.guests.push(seat);
    } else {
      this.lobby = {
        host: seat,
        guests: [],
        roomId: crypto.randomUUID(),
        seed: crypto.getRandomValues(new Uint32Array(1))[0] >>> 1,
        code,
        expiresAt: Date.now() + this.inviteLifetime,
        sequence: 0,
        phase: "lobby",
        loadingTimer: null,
      };
    }
    // Keep the object awake until an unclaimed reservation is released.
    setTimeout(() => {
      if (seat.ticket) this.leave(seat);
    }, this.ticketLifetime);
    return Response.json(
      {
        roomId: this.lobby!.roomId,
        socketId: this.socketId,
        code,
        role: room ? "guest" : "host",
        ticket,
        expiresAt: deadline,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  private openSocket(): Response {
    if (this.pending >= 4) return new Response(null, { status: 429 });
    const { 0: client, 1: socket } = new WebSocketPair();
    let member: Seat | undefined;
    let pending = true;
    this.pending++;
    socket.accept();
    const timeout = setTimeout(() => {
      finishAuth();
      socket.close(4408, "auth_timeout");
    }, 5000);
    const finishAuth = () => {
      if (!pending) return;
      pending = false;
      this.pending--;
      clearTimeout(timeout);
    };
    const disconnect = () => {
      finishAuth();
      if (member) this.leave(member);
    };
    socket.addEventListener("close", disconnect);
    socket.addEventListener("error", disconnect);
    socket.addEventListener("message", ({ data }) => {
      if (member) return this.receive(member, data);
      if (!pending) return;
      finishAuth();
      let auth:
        | {
            ticket?: unknown;
            type?: unknown;
            protocolVersion?: unknown;
            generatorVersion?: unknown;
          }
        | undefined;
      try {
        if (typeof data === "string" && data.length <= 256)
          auth = JSON.parse(data);
      } catch {
        socket.close(4401, "invalid_ticket");
        return;
      }
      const room = this.lobby;
      const seat = room && members(room).find((s) => s.ticket === auth?.ticket);
      if (
        !room ||
        !seat ||
        !seat.ticket ||
        auth?.type !== "room.auth" ||
        auth.ticket !== seat.ticket ||
        Date.now() >= seat.deadline
      ) {
        socket.close(4401, "invalid_ticket");
        return;
      }
      if (
        auth.protocolVersion !== PROTOCOL_VERSION ||
        auth.generatorVersion !== GENERATOR_VERSION
      ) {
        this.leave(seat);
        socket.close(4406, "unsupported_version");
        return;
      }
      if (seat !== room.host && !room.host.socket) {
        socket.close(4409, "host_pending");
        return;
      }
      // Consume synchronously before any room state or messages can reach this socket.
      seat.ticket = undefined;
      seat.socket = socket;
      member = seat;
      for (const peer of members(room)) peer.ready = false;
      this.sendState();
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  private sendState() {
    const room = this.lobby;
    if (!room?.host.socket) return;
    const seats = members(room).filter((s) => s.socket);
    const roster = seats.map(({ role, username, avatarId, ready }) => ({
      role,
      username,
      avatarId,
      ready,
    }));
    const { roomId, seed, phase, runId, spawns } = room;
    const state = {
      type: "room.state",
      roomId,
      seed,
      phase,
      runId,
      spawns,
      players: seats.length,
      roster,
      protocolVersion: PROTOCOL_VERSION,
      generatorVersion: GENERATOR_VERSION,
    };
    for (const seat of seats) {
      const admin =
        seat === room.host
          ? {
              code: room.code,
              expiresAt: room.expiresAt,
              guestSeatIds:
                phase === "lobby" && seats.length > 1
                  ? seats.slice(1).map((s) => s.seatId)
                  : undefined,
            }
          : {};
      seat.socket?.send(
        JSON.stringify({ ...state, role: seat.role, ...admin }),
      );
    }
  }

  private leave(seat: Seat) {
    const room = this.lobby;
    if (!room || !members(room).includes(seat)) return;
    if (seat === room.host || room.phase !== "lobby") {
      clearTimeout(room.loadingTimer);
      this.lobby = undefined;
      for (const peer of members(room))
        if (peer !== seat)
          peer.socket?.close(
            1000,
            seat === room.host ? "host_left" : "guest_left",
          );
      return;
    }
    room.guests = room.guests.filter((s) => s !== seat);
    if (seat.socket) {
      for (const peer of members(room)) peer.ready = false;
      this.sendState();
    }
  }

  private relay(
    room: Lobby,
    seat: Seat,
    frame: Controls | Snapshot,
    data: string,
  ) {
    const now = Date.now();
    if (now - seat.windowStart >= 1000) {
      seat.windowStart = now;
      seat.frames = 0;
    }
    if (++seat.frames > 40) {
      this.leave(seat);
      seat.socket?.close(4429, "too_many_messages");
      return;
    }
    if (room.phase !== "playing" || !room.runId || frame.runId !== room.runId)
      return;
    if (frame.type === "player.input") {
      if (
        seat === room.host ||
        data.length > 512 ||
        !validInput(frame, room.runId) ||
        frame.seq <= seat.lastSeq ||
        (frame.jumpId && frame.jumpId < seat.lastJump)
      )
        return;
      seat.lastSeq = frame.seq;
      if (frame.jumpId) seat.lastJump = frame.jumpId;
      room.host.socket?.send(JSON.stringify({ ...frame, role: seat.role }));
      return;
    }
    if (seat !== room.host || frame.tick <= seat.lastSeq) return;
    const seats = members(room);
    if (
      !validSnapshot(
        frame,
        room.runId,
        seats.map((s) => s.role),
      ) ||
      frame.knights.some((k, i) =>
        i === 0
          ? k.seq !== 0 || k.jumpId !== 0
          : k.seq > seats[i].lastSeq || k.jumpId > seats[i].lastJump,
      )
    )
      return;
    seat.lastSeq = frame.tick;
    for (const guest of room.guests) guest.socket?.send(data);
  }

  private receive(seat: Seat, data: string | ArrayBuffer) {
    const room = this.lobby;
    if (!room || !seat.socket || !members(room).includes(seat)) return;
    let message: {
      type?: unknown;
      text?: unknown;
      ready?: unknown;
      clientMessageId?: unknown;
      guestSeatId?: unknown;
      spawns?: unknown;
      runId?: unknown;
    } | null = null;
    try {
      if (typeof data === "string" && data.length <= 2048)
        message = JSON.parse(data);
    } catch {
      this.leave(seat);
      seat.socket.close(1007, "invalid_json");
      return;
    }
    if (message?.type === "room.leave") {
      this.leave(seat);
      seat.socket.close(1000, "left");
      return;
    }
    if (
      (message?.type === "player.input" ||
        message?.type === "world.snapshot") &&
      typeof data === "string"
    ) {
      return this.relay(room, seat, message as Controls | Snapshot, data);
    }
    if (++seat.messages > 10) {
      this.leave(seat);
      seat.socket.close(4429, "too_many_messages");
      return;
    }
    setTimeout(() => seat.messages--, 10_000);
    if (message?.type === "ping") {
      seat.socket.send('{"type":"pong"}');
      return;
    }
    if (message?.type === "room.remove_guest") {
      const guest = room.guests.find((s) => s.seatId === message?.guestSeatId);
      if (
        seat !== room.host ||
        room.phase !== "lobby" ||
        !guest?.socket ||
        message.guestSeatId !== guest.seatId
      )
        return;
      this.leave(guest);
      guest.socket.close(4403, "removed_by_host");
      return;
    }
    if (message?.type === "room.ready" && typeof message.ready === "boolean") {
      if (
        room.phase !== "lobby" ||
        !room.host.socket ||
        !room.guests.some((s) => s.socket) ||
        seat.ready === message.ready
      )
        return;
      seat.ready = message.ready;
      this.sendState();
      return;
    }
    if (message?.type === "room.start") {
      if (room.phase !== "lobby" || seat !== room.host) return;
      const seats = members(room).filter((s) => s.socket);
      const spawns = readSpawns(message.spawns, seats);
      if (spawns && seats.length >= 2 && seats.every((s) => s.ready)) {
        // Unclaimed tickets must neither block the visible roster nor join a running game.
        room.guests = seats.slice(1);
        room.spawns = spawns;
        room.phase = "loading";
        const runId = crypto.randomUUID();
        room.runId = runId;
        room.loadingTimer = setTimeout(() => {
          if (
            this.lobby !== room ||
            room.phase !== "loading" ||
            room.runId !== runId
          )
            return;
          this.lobby = undefined;
          for (const s of seats) s.socket?.close(4410, "loading_timeout");
        }, this.loadTimeout);
      }
      // An unchanged lobby state releases the host's pending Start button.
      this.sendState();
      return;
    }
    if (message?.type === "world.ready") {
      if (
        room.phase !== "loading" ||
        message.runId !== room.runId ||
        seat.worldReady
      )
        return;
      seat.worldReady = true;
      if (members(room).every((s) => s.worldReady)) {
        clearTimeout(room.loadingTimer);
        room.phase = "playing";
        this.sendState();
      }
      return;
    }
    if (message?.type !== "chat.send") {
      seat.socket.send('{"type":"error","code":"invalid_message"}');
      return;
    }
    const text = typeof message.text === "string" ? message.text.trim() : "";
    const { clientMessageId } = message;
    if (
      !text ||
      [...text].length > 200 ||
      typeof clientMessageId !== "number" ||
      !Number.isSafeInteger(clientMessageId) ||
      clientMessageId <= 0
    ) {
      seat.socket.send('{"type":"chat.error","code":"invalid_message"}');
      return;
    }
    if (clientMessageId <= seat.lastChatId) return;
    if (seat.chatMessages >= CHAT_LIMIT) {
      seat.socket.send('{"type":"chat.error","code":"rate_limited"}');
      return;
    }
    seat.lastChatId = clientMessageId;
    seat.chatMessages++;
    setTimeout(() => seat.chatMessages--, CHAT_WINDOW_MS);
    const chat = JSON.stringify({
      type: "chat.message",
      id: ++room.sequence,
      sender: seat.role,
      text,
    });
    for (const member of members(room)) member.socket?.send(chat);
  }
}
