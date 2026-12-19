import { clearLoginCookies, readCookie } from "../shared/cookies.mts";
import { endpoint, error } from "../shared/http.mts";
import { refreshSession, startSession } from "../shared/session.mts";

export default endpoint("POST", async (req) => {
  const token = readCookie(req, "ck_refresh");
  if (!token) return clearLoginCookies(req, error(401, "Sign in required"));
  const response = await startSession(
    req,
    await refreshSession(token),
    "Session expired",
  );
  return response.status === 401 ? clearLoginCookies(req, response) : response;
});

export const config = { path: "/api/auth/refresh" };
