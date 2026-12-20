import { readCookie } from "../shared/cookies.mts";
import {
  endpoint,
  error,
  unavailable,
  upstreamFailure,
} from "../shared/http.mts";
import { playerRequest } from "../shared/supabase.mts";

export default endpoint("GET", async (req) => {
  const token = readCookie(req, "ck_access");
  if (!token) return error(401, "Sign in required");

  const response = await playerRequest("ck_player_profiles", token);

  if (response.status === 401) return error(401, "Session expired");
  if (response.status === 403) return error(403, "Profile access denied");
  if (!response.ok) return upstreamFailure(response) ?? unavailable();
  const rows: unknown = await response.json();

  if (!Array.isArray(rows) || rows.length > 1) return unavailable();

  if (rows.length === 0) {
    return Response.json({
      success: true,
      profile: null,
    });
  }
  const { username, avatar_id: avatarId } = rows[0] ?? {};

  if (
    (username !== null &&
      (typeof username !== "string" ||
        !/^[A-Za-z0-9_]{3,20}$/.test(username))) ||
    !Number.isInteger(avatarId) ||
    avatarId < 1 ||
    avatarId > 28
  ) {
    return unavailable();
  }

  return Response.json({
    success: true,
    profile: { username, avatarId },
  });
});

export const config = { path: "/api/player/profile" };
