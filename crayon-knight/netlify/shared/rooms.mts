import { isIP } from "node:net";
import { readCookie } from "./cookies.mts";
import { endpoint, error, upstreamFailure } from "./http.mts";
import { readProfile } from "./profile.mts";
import { player } from "./session.mts";
import { supabaseRequest } from "./supabase.mts";

const invite = /^[A-HJ-NP-Z2-9]{8}$/;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const offline = () => error(503, "Room service unavailable");

export function roomEndpoint(action: "create" | "join") {
  return endpoint("POST", async (req, body, context) => {
    const token = readCookie(req, "ck_access");
    if (!token) return error(401, "Sign in required");
    const count = Object.keys(body).length;
    const code =
      typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    if (action === "join" && (count !== 1 || !invite.test(code))) {
      return error(400, "Enter an eight-character invite code");
    }
    if (action === "create" && count)
      return error(400, "Expected an empty object");

    const auth = await supabaseRequest("/user", {
      method: "GET",
      accessToken: token,
    });
    if (!auth.ok) return upstreamFailure(auth) ?? error(401, "Session expired");
    const user = player(await auth.json());
    if (!user?.id) return error(502, "Invalid session response");
    const profile = await readProfile(token);
    if (profile instanceof Response) return profile;
    if (profile && profile.userId !== user.id)
      return error(403, "Profile access denied");
    if (!profile?.username)
      return error(403, "Save a username before playing multiplayer");

    const base = process.env.ROOM_SERVICE_URL?.trim();
    const secret = process.env.ROOM_SERVICE_SECRET?.trim();
    const ip = context?.ip;
    if (!ip || !isIP(ip) || !base || !secret || secret.length < 32)
      return offline();
    try {
      const url = new URL("/" + action, base);
      const local =
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
      if (
        local &&
        !["localhost", "127.0.0.1", "[::1]"].includes(new URL(req.url).hostname)
      )
        return offline();
      if (!local && url.protocol !== "https:") return offline();
      const response = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: "Bearer " + secret,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          accountId: user.id,
          ip,
          code: code || undefined,
          username: profile.username,
          avatarId: profile.avatarId,
        }),
      });
      if (response.status === 404)
        return error(404, "Invalid or expired invite code");
      if (response.status === 409) {
        return error(
          409,
          (await response.text()) === "already_joined"
            ? "You already have a seat in this room"
            : "Room is full",
        );
      }
      if (response.status === 429)
        return upstreamFailure(response) ?? offline();
      if (!response.ok) return offline();

      const {
        roomId,
        code: assigned,
        role,
        ticket,
        expiresAt,
        socketId,
      } = await response.json();
      if (
        typeof roomId !== "string" ||
        !uuid.test(roomId) ||
        typeof socketId !== "string" ||
        !/^[a-f0-9]{64}$/.test(socketId) ||
        typeof ticket !== "string" ||
        !uuid.test(ticket) ||
        ticket === roomId ||
        typeof assigned !== "string" ||
        !invite.test(assigned) ||
        (code && assigned !== code) ||
        role !== (action === "create" ? "host" : "guest") ||
        !Number.isSafeInteger(expiresAt) ||
        expiresAt <= Date.now() ||
        expiresAt > Date.now() + 30_000
      )
        return offline();
      const socketUrl =
        (local ? "ws://" : "wss://") + url.host + "/socket/" + socketId;
      return Response.json({
        success: true,
        roomId,
        code: assigned,
        role,
        ticket,
        expiresAt,
        socketUrl,
      });
    } catch {
      return offline();
    }
  });
}
