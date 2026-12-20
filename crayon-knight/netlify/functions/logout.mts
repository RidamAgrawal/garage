import { clearSession, readCookie } from "../shared/cookies.mts";
import { endpoint, unavailable, upstreamFailure } from "../shared/http.mts";
import { refreshSession } from "../shared/session.mts";
import { supabaseRequest } from "../shared/supabase.mts";

function revoke(accessToken: string) {
  return supabaseRequest("/logout?scope=local", {
    method: "POST",
    accessToken,
  });
}

export default endpoint("POST", async (req) => {
  const access = readCookie(req, "ck_access");
  const refresh = readCookie(req, "ck_refresh");
  const done = () => clearSession(req, Response.json({ success: true }));
  try {
    let result = access ? await revoke(access) : null;
    if (
      refresh &&
      (!result || result.status === 401 || result.status === 403)
    ) {
      const rotated = await refreshSession(refresh);
      if (!rotated.ok) {
        const failure = upstreamFailure(rotated);
        return failure ? clearSession(req, failure) : done();
      }
      const { access_token } = await rotated.json();
      if (!access_token) return clearSession(req, unavailable());
      result = await revoke(access_token);
    }
    if (
      result &&
      !result.ok &&
      result.status !== 401 &&
      result.status !== 403
    ) {
      return clearSession(req, upstreamFailure(result) ?? unavailable());
    }
    return done();
  } catch {
    // Local sign-out must still work during a Supabase outage.
    return clearSession(req, unavailable());
  }
});

export const config = { path: "/api/auth/logout" };
