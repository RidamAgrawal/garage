import { setCookie } from "./cookies.mts";
import { error, unavailable, upstreamFailure } from "./http.mts";
import { supabaseRequest } from "./supabase.mts";

export function player(user: unknown) {
  if (
    !user ||
    typeof user !== "object" ||
    !("id" in user) ||
    typeof user.id !== "string" ||
    !("email" in user) ||
    typeof user.email !== "string"
  )
    return null;
  return { id: user.id, email: user.email };
}

export async function startSession(
  req: Request,
  response: Response,
  failure: string,
) {
  if (!response.ok) return upstreamFailure(response) ?? error(401, failure);
  const session = await response.json();
  const user = player(session?.user);
  if (
    !user ||
    typeof session.access_token !== "string" ||
    !session.access_token ||
    typeof session.refresh_token !== "string" ||
    !session.refresh_token ||
    !Number.isSafeInteger(session.expires_in) ||
    session.expires_in <= 0
  ) {
    return unavailable();
  }
  const result = Response.json({ success: true, user });
  setCookie(req, result, "ck_access", session.access_token, session.expires_in);
  setCookie(req, result, "ck_refresh", session.refresh_token, 30 * 86400);
  return result;
}

export function refreshSession(token: string) {
  return supabaseRequest("/token?grant_type=refresh_token", {
    method: "POST",
    body: { refresh_token: token },
  });
}
