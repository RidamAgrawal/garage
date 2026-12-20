import { readCookie, setCookie } from "../shared/cookies.mts";
import { endpoint } from "../shared/http.mts";
import { startSession } from "../shared/session.mts";
import { supabaseRequest } from "../shared/supabase.mts";

export default endpoint("GET", async (req) => {
  const redirect = new Response(null, {
    status: 303,
    headers: { Location: "/#oauth-error", "Referrer-Policy": "no-referrer" },
  });
  setCookie(req, redirect, "ck_pkce", "", 0);

  const params = new URL(req.url).searchParams;
  if (params.get("error") === "access_denied") {
    redirect.headers.set("Location", "/#oauth-cancelled");
    return redirect;
  }

  const codes = params.getAll("code");
  const verifier = readCookie(req, "ck_pkce");
  if (
    params.has("error") ||
    params.has("error_code") ||
    params.has("error_description") ||
    codes.length !== 1 ||
    !/^\S+$/.test(codes[0]) ||
    !verifier ||
    !/^[A-Za-z0-9_-]{43}$/.test(verifier)
  )
    return redirect;

  let session: Response;
  try {
    const url = new URL(process.env.SUPABASE_URL ?? "");
    if (url.protocol !== "https:" || url.username || url.password)
      return redirect;

    const exchange = await supabaseRequest("/token?grant_type=pkce", {
      method: "POST",
      body: { auth_code: codes[0], code_verifier: verifier },
    });
    session = await startSession(req, exchange, "Sign in failed");
  } catch {
    return redirect;
  }

  if (!session.ok) return redirect;
  for (const cookie of session.headers.getSetCookie())
    redirect.headers.append("Set-Cookie", cookie);
  redirect.headers.set("Location", "/");
  return redirect;
});

export const config = { path: "/api/auth/oauth/callback" };
