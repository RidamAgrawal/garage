import { readCookie } from "../shared/cookies.mts";
import {
  endpoint,
  error,
  unavailable,
  upstreamFailure,
} from "../shared/http.mts";
import { player } from "../shared/session.mts";
import { supabaseRequest } from "../shared/supabase.mts";

export default endpoint("GET", async (req) => {
  const accessToken = readCookie(req, "ck_access");
  if (!accessToken) return error(401, "Sign in required");
  const response = await supabaseRequest("/user", {
    method: "GET",
    accessToken,
  });
  if (!response.ok)
    return upstreamFailure(response) ?? error(401, "Session expired");
  const user = player(await response.json());
  return user ? Response.json({ success: true, user }) : unavailable();
});

export const config = { path: "/api/auth/me" };
