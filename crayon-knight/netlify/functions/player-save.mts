import { readCookie } from "../shared/cookies.mts";
import { endpoint, error, upstreamFailure } from "../shared/http.mts";
import { playerRequest } from "../shared/supabase.mts";

export default endpoint("GET", async (req) => {
  const token = readCookie(req, "ck_access");

  if (!token) return error(401, "Sign in required");

  const response = await playerRequest("ck_player_saves", token);

  if (response.status === 401) return error(401, "Session expired");
  if (response.status === 403) return error(403, "Save access denied");

  if (!response.ok) {
    const failure = upstreamFailure(response);

    if (failure?.status === 429) return failure;

    return error(502, "Cloud save unavailable");
  }
  const rows: unknown = await response.json();

  if (!Array.isArray(rows) || rows.length > 1) {
    return error(502, "Invalid cloud save");
  }

  if (rows.length === 0) {
    return Response.json({
      success: true,
      save: null,
    });
  }
  const { high_score: highScore, updated_at: updatedAt } = rows[0] ?? {};

  if (
    !Number.isInteger(highScore) ||
    highScore < 0 ||
    highScore > 2147483647 ||
    typeof updatedAt !== "string" ||
    !Number.isFinite(Date.parse(updatedAt))
  ) {
    return error(502, "Invalid cloud save");
  }

  return Response.json({
    success: true,
    save: { highScore, updatedAt },
  });
});

export const config = {
  path: "/api/player/save",
};
