import { authService } from "@/services/AuthService";
import { TerrainSampler, type SpawnGroup } from "@/world/TerrainSampler";

import {
  PROTOCOL_VERSION,
  ROLES,
  validInput,
  validSnapshot,
  type Role,
  type GuestInput,
  type Controls,
  type Snapshot,
} from "../../rooms/protocol";
export type RoomPlayer = {
  role: Role;
  username: string;
  avatarId: number;
  ready: boolean;
};

export type RoomChatMessage = {
  id: number;
  sender: Role;
  text: string;
};

const GENERATOR_VERSION = 1;

export type RoomState = {
  roomId: string;
  guestSeatIds?: string[];
  code: string;
  role: Role;
  players: number;
  roster: RoomPlayer[];
  seed: number;
  phase: "lobby" | "loading" | "playing";
  protocolVersion: typeof PROTOCOL_VERSION;
  generatorVersion: typeof GENERATOR_VERSION;
  runId?: string;
  spawns?: SpawnGroup;
};

export type RoomChatError = "invalid_message" | "rate_limited";

type RoomEvents = {
  input?: (frame: GuestInput) => void;
  snapshot?: (frame: Snapshot) => void;
  state: (room: RoomState) => void;
  chat?: (message: RoomChatMessage) => void;
  timing?: (connectMs: number, roundTripMs: number) => void;
  closed: (message: string) => void;
  chatError?: (code: RoomChatError) => void;
};

export const INVITE_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;
const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function validPlayer(player: RoomPlayer | null, index: number) {
  return (
    !!player &&
    ROLES.includes(player.role) &&
    (index === 0) === (player.role === "host") &&
    typeof player.username === "string" &&
    /^[A-Za-z0-9_]{3,20}$/.test(player.username) &&
    Number.isInteger(player.avatarId) &&
    player.avatarId >= 1 &&
    player.avatarId <= 28 &&
    typeof player.ready === "boolean"
  );
}

function validPhase(previous: RoomState["phase"] | undefined, next: unknown) {
  if (next === "lobby") return previous === undefined || previous === "lobby";
  if (next === "loading") return previous === "lobby" || previous === "loading";
  return (
    next === "playing" && (previous === "loading" || previous === "playing")
  );
}

export async function openRoom(
  invite: string | undefined,
  events: RoomEvents,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const start = performance.now();
  const owner = authService.currentUser?.id;
  const code = invite?.trim().toUpperCase();
  if (code !== undefined && !INVITE_CODE_PATTERN.test(code))
    throw new Error("Enter the eight-character invite code.");
  const reserve = () =>
    fetch(code ? "/api/rooms/join" : "/api/rooms/create", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
    });
  let response = await reserve();
  if (response.status === 401) {
    signal?.throwIfAborted();
    const session = await authService.restoreSession();
    signal?.throwIfAborted();
    if (session.status === "unavailable")
      throw new Error("Session unavailable. Try again.");
    if (session.status !== "authenticated") throw new Error("Sign in required");
    if (owner && session.user.id !== owner)
      throw new Error("Account changed. Reopen Multiplayer.");
    response = await reserve();
  }
  const grant = await response.json();
  if (owner && authService.currentUser?.id !== owner)
    throw new Error("Account changed. Reopen Multiplayer.");
  if (!response.ok || !grant?.success)
    throw new Error(grant?.message || "Unable to reserve a seat.");
  const url = new URL(grant.socketUrl);
  const loopback =
    location.origin === "http://localhost:8888" &&
    url.protocol === "ws:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    (!loopback &&
      url.protocol !== "wss:" &&
      !(
        import.meta.env.MODE === "lan" &&
        url.protocol === "ws:" &&
        url.host === location.host
      )) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/socket\/[a-f0-9]{64}$/.test(url.pathname) ||
    typeof grant.ticket !== "string" ||
    grant.ticket.length !== 36 ||
    typeof grant.roomId !== "string" ||
    !grant.roomId ||
    grant.role !== (code ? "guest" : "host") ||
    typeof grant.code !== "string" ||
    !INVITE_CODE_PATTERN.test(grant.code) ||
    (code && code !== grant.code)
  ) {
    throw new Error("Invalid room connection details.");
  }
  signal?.throwIfAborted();

  let disposed = false;
  const socket = new WebSocket(url);
  const isOpen = () => !disposed && socket.readyState === WebSocket.OPEN;
  let connectedAt = 0;
  let seed: number | undefined;
  let runId: string | undefined;
  let phase: RoomState["phase"] | undefined;
  let spawns: SpawnGroup | undefined;
  let guestSeatIds: string[] | undefined;
  let roles: Role[] = [];
  let localRole: Role | undefined;
  let lastTick = 0;
  const lastSeq = new Map<Role, number>();
  let nextChatId = 1;
  const timeout = window.setTimeout(() => {
    if (!disposed && socket.readyState < WebSocket.CLOSING) socket.close(4000);
  }, 10000);
  socket.onopen = () => {
    if (!isOpen()) return;
    socket.send(
      JSON.stringify({
        type: "room.auth",
        ticket: grant.ticket,
        protocolVersion: PROTOCOL_VERSION,
        generatorVersion: GENERATOR_VERSION,
      }),
    );
    delete grant.ticket;
  };
  socket.onmessage = ({ data }) => {
    if (!isOpen()) return;
    let msg;
    try {
      if (typeof data === "string" && data.length <= 2048)
        msg = JSON.parse(data);
    } catch {
      socket.close(4002);
      return;
    }
    if (
      msg?.type === "room.state" &&
      msg.roomId === grant.roomId &&
      (msg.role === "host" ? "host" : "guest") === grant.role &&
      (!localRole || localRole === msg.role) &&
      Number.isInteger(msg.players) &&
      msg.players >= 1 &&
      msg.players <= ROLES.length &&
      (msg.guestSeatIds === undefined ||
        (msg.role === "host" &&
          msg.phase === "lobby" &&
          msg.players > 1 &&
          Array.isArray(msg.guestSeatIds) &&
          msg.guestSeatIds.length === msg.players - 1 &&
          msg.guestSeatIds.every(
            (id: unknown) => typeof id === "string" && UUID_V4_PATTERN.test(id),
          ) &&
          new Set(msg.guestSeatIds).size === msg.guestSeatIds.length)) &&
      Array.isArray(msg.roster) &&
      msg.roster.length === msg.players &&
      msg.roster.every(validPlayer) &&
      msg.roster.some((p: RoomPlayer) => p.role === msg.role) &&
      new Set(msg.roster.map((p: RoomPlayer) => p.role)).size === msg.players &&
      validPhase(phase, msg.phase) &&
      (runId === undefined || msg.runId === runId) &&
      (msg.phase === "lobby"
        ? msg.runId === undefined && msg.spawns === undefined
        : typeof msg.runId === "string" &&
          UUID_V4_PATTERN.test(msg.runId) &&
          msg.players >= 2 &&
          msg.roster.every((player: RoomPlayer) => player.ready)) &&
      (seed === undefined || seed === msg.seed) &&
      Number.isInteger(msg.seed) &&
      msg.seed >= 0 &&
      msg.seed < 2 ** 31
    ) {
      if (
        msg.protocolVersion !== PROTOCOL_VERSION ||
        msg.generatorVersion !== GENERATOR_VERSION
      ) {
        socket.close(4406, "unsupported_version");
        return;
      }
      const nextRoles: Role[] = msg.roster.map((p: RoomPlayer) => p.role);
      if (msg.phase !== "lobby") {
        const expected =
          spawns ?? new TerrainSampler(msg.seed).findSafeSpawns(nextRoles);
        if (
          !expected ||
          nextRoles.join() !== roles.join() ||
          !msg.spawns ||
          Object.keys(msg.spawns).length !== nextRoles.length ||
          nextRoles.some(
            (role) =>
              !expected[role] ||
              msg.spawns[role]?.tx !== expected[role]?.tx ||
              msg.spawns[role]?.ty !== expected[role]?.ty,
          )
        ) {
          socket.close(4002);
          return;
        }
        spawns = expected;
      }
      roles = nextRoles;
      localRole = msg.role;
      if (!connectedAt) {
        window.clearTimeout(timeout);
        connectedAt = performance.now();
        seed = msg.seed;
        if (events.timing) socket.send('{"type":"ping"}');
      }
      guestSeatIds = msg.guestSeatIds;
      runId = msg.runId;
      phase = msg.phase;
      events.state({
        roomId: msg.roomId,
        runId,
        spawns,
        protocolVersion: msg.protocolVersion,
        generatorVersion: msg.generatorVersion,
        guestSeatIds,
        phase: msg.phase,
        role: msg.role,
        seed: msg.seed,
        players: msg.players,
        roster: msg.roster,
        code: grant.code,
      });
    } else if (
      phase === "playing" &&
      runId &&
      msg?.type === "player.input" &&
      localRole === "host"
    ) {
      if (
        msg.role === "host" ||
        !roles.includes(msg.role) ||
        !validInput(msg, runId, true) ||
        msg.seq <= (lastSeq.get(msg.role) ?? 0)
      )
        return;
      lastSeq.set(msg.role, msg.seq);
      events.input?.(msg);
    } else if (
      phase === "playing" &&
      runId &&
      msg?.type === "world.snapshot" &&
      localRole !== "host"
    ) {
      if (!validSnapshot(msg, runId, roles) || msg.tick <= lastTick) return;
      lastTick = msg.tick;
      events.snapshot?.(msg);
    } else if (connectedAt && msg?.type === "pong") {
      events.timing?.(
        Math.round(connectedAt - start),
        Math.round(performance.now() - connectedAt),
      );
    } else if (
      connectedAt &&
      msg?.type === "chat.message" &&
      roles.includes(msg.sender) &&
      typeof msg.text === "string" &&
      msg.text.trim().length > 0 &&
      [...msg.text].length <= 200 &&
      Number.isSafeInteger(msg.id) &&
      msg.id > 0
    ) {
      events.chat?.({
        id: msg.id,
        sender: msg.sender,
        text: msg.text,
      });
    } else if (
      connectedAt &&
      msg?.type === "chat.error" &&
      (msg.code === "invalid_message" || msg.code === "rate_limited")
    ) {
      events.chatError?.(msg.code);
    } else {
      socket.close(4002);
    }
  };
  socket.onclose = ({ code, reason }) => {
    if (disposed) return;
    disposed = true;
    window.clearTimeout(timeout);
    if (code === 1000) {
      if (reason === "host_left") return events.closed("Host closed the room.");
      if (reason === "guest_left") return events.closed("Guest left the game.");
      return events.closed("Left the room.");
    }
    if (code === 1006) return events.closed("Connection lost. Please rejoin.");
    if (code === 4403) return events.closed("You were removed by the host.");
    if (code === 4406)
      return events.closed(
        "Unsupported game version. Reload the game and try again.",
      );
    if (code === 4429)
      return events.closed("Too many messages. Please wait and rejoin.");
    if (code === 4409)
      return events.closed("Host is still connecting. Try again shortly.");
    if (code === 4410)
      return events.closed("World loading timed out. Create a new room.");
    events.closed("Connection closed. Create or join again.");
  };
  return {
    send(text: string) {
      text = text.trim();
      if (!connectedAt || !isOpen() || !text || [...text].length > 200)
        return false;
      socket.send(
        JSON.stringify({
          type: "chat.send",
          clientMessageId: nextChatId++,
          text,
        }),
      );
      return true;
    },
    leave() {
      if (disposed) return;
      disposed = true;
      window.clearTimeout(timeout);
      if (socket.readyState >= WebSocket.CLOSING) return;
      if (socket.readyState === WebSocket.OPEN && connectedAt)
        socket.send('{"type":"room.leave"}');
      socket.close(1000);
    },
    setReady(ready: boolean) {
      if (phase !== "lobby" || !isOpen()) return false;
      socket.send(JSON.stringify({ type: "room.ready", ready }));
      return true;
    },
    removeGuest(targetId: string) {
      if (!isOpen() || !guestSeatIds?.includes(targetId)) return false;
      socket.send(
        JSON.stringify({ type: "room.remove_guest", guestSeatId: targetId }),
      );
      return true;
    },
    startGame(spawns: SpawnGroup) {
      if (phase !== "lobby" || !isOpen() || grant.role !== "host") return false;
      socket.send(
        JSON.stringify({
          type: "room.start",
          spawns: Object.fromEntries(
            Object.entries(spawns).map(([r, { tx, ty }]) => [r, { tx, ty }]),
          ),
        }),
      );
      return true;
    },
    sendFrame(frame: Controls | Snapshot) {
      if (
        !isOpen() ||
        phase !== "playing" ||
        frame.runId !== runId ||
        (frame.type === "world.snapshot") !== (localRole === "host") ||
        socket.bufferedAmount > 4096
      )
        return false;
      socket.send(JSON.stringify(frame));
      return true;
    },
    worldReady(targetId: string): boolean {
      if (phase !== "loading" || targetId !== runId || !isOpen()) return false;
      socket.send(JSON.stringify({ type: "world.ready", runId }));
      return true;
    },
  };
}

export type RoomConnection = Awaited<ReturnType<typeof openRoom>>;
