import { readCookie } from "../shared/cookies.mts";
import {
  endpoint,
  error,
  unavailable,
  upstreamFailure,
} from "../shared/http.mts";
import { playerRequest } from "../shared/supabase.mts";

function profileError(response: Response) {
  if (response.status === 401) return error(401, "Session expired");
  if (response.status === 403) return error(403, "Profile access denied");
  return upstreamFailure(response) ?? unavailable();
}
export default endpoint("POST", async (req, body) => {
  const token = readCookie(req, "ck_access");
  if (!token) return error(401, "Sign in required");

  const { username, avatarId } = body;

  if (Object.keys(body).length !== 2) {
    return error(400, "Expected username and avatarId");
  }

  if (typeof username !== "string" || !/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    return error(400, "Use 3-20 letters, numbers or underscores.");
  }

  if (
    typeof avatarId !== "number" ||
    !Number.isInteger(avatarId) ||
    avatarId < 1 ||
    avatarId > 28
  ) {
    return error(400, "Choose an avatar from 1 to 28.");
  }
  const table = "ck_player_profiles";
  const read = await playerRequest(table, token);

  if (!read.ok) return profileError(read);

  const rows: unknown = await read.json();

  if (!Array.isArray(rows) || rows.length > 1) {
    return unavailable();
  }

  const userId = rows[0]?.user_id;

  if (rows.length === 1 && (typeof userId !== "string" || !userId)) {
    return unavailable();
  }
  const data = {
    username,
    avatar_id: avatarId,
  };

  const write = await playerRequest(
    table,
    token,
    rows.length === 0
      ? { method: "POST", body: data }
      : { method: "PATCH", userId, body: data },
  );
  if (write.status === 409) {
    const conflict = await write.json();

    if (
      conflict?.code === "23505" &&
      typeof conflict.message === "string" &&
      conflict.message.includes('"ck_username_unique"')
    ) {
      return error(409, "Username already taken.");
    }

    return error(409, "Profile changed. Reload and try again.");
  }

  if (!write.ok) return profileError(write);
  const saved: unknown = await write.json();

  if (
    !Array.isArray(saved) ||
    saved.length !== 1 ||
    saved[0]?.username !== username ||
    saved[0]?.avatar_id !== avatarId
  ) {
    return unavailable();
  }

  return Response.json({
    success: true,
    profile: { username, avatarId },
  });
});

export const config = {
  path: "/api/player/profile/update",
};
