import { error, unavailable, upstreamFailure } from "./http.mts";
import { playerRequest } from "./supabase.mts";

export async function readProfile(token: string) {
  const response = await playerRequest("ck_player_profiles", token);
  if (response.status === 401) return error(401, "Session expired");
  if (response.status === 403) return error(403, "Profile access denied");
  if (!response.ok) return upstreamFailure(response) ?? unavailable();
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || rows.length > 1) return unavailable();
  if (!rows.length) return null;

  const { user_id: userId, username, avatar_id: avatarId } = rows[0] ?? {};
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
  return { userId, username, avatarId };
}
