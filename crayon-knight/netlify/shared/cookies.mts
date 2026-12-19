type CookieName = "ck_access" | "ck_refresh" | "ck_recovery" | "ck_pkce";

export function readCookie(req: Request, name: CookieName) {
  const pair = req.headers
    .get("cookie")
    ?.split(";")
    .find((part) => part.trim().startsWith(name + "="));
  return pair?.trim().slice(name.length + 1);
}

export function setCookie(
  req: Request,
  response: Response,
  name: CookieName,
  value: string,
  seconds: number,
) {
  const url = new URL(req.url);
  const local =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const cookiePath: Record<CookieName, string> = {
    ck_access: "/api",
    ck_refresh: "/api/auth",
    ck_recovery: "/api/auth/reset-password",
    ck_pkce: "/api/auth/oauth/callback",
  };
  const path = cookiePath[name];
  response.headers.append(
    "Set-Cookie",
    `${name}=${value}; Path=${path}; Max-Age=${seconds}; HttpOnly; SameSite=Lax${local ? "" : "; Secure"}`,
  );
}

export function clearLoginCookies(req: Request, response: Response) {
  setCookie(req, response, "ck_access", "", 0);
  setCookie(req, response, "ck_refresh", "", 0);
  return response;
}

export function clearSession(req: Request, response: Response) {
  clearLoginCookies(req, response);
  setCookie(req, response, "ck_recovery", "", 0);
  setCookie(req, response, "ck_pkce", "", 0);
  return response;
}
