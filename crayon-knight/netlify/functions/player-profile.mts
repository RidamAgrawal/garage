import { readCookie } from "../shared/cookies.mts";
import { endpoint, error } from "../shared/http.mts";
import { readProfile } from "../shared/profile.mts";

export default endpoint("GET", async (req) => {
  const token = readCookie(req, "ck_access");
  if (!token) return error(401, "Sign in required");

  const profile = await readProfile(token);
  if (profile instanceof Response) return profile;
  return Response.json({
    success: true,
    profile: profile && {
      username: profile.username,
      avatarId: profile.avatarId,
    },
  });
});

export const config = { path: "/api/player/profile" };
