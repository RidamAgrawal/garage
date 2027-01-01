type Body = Record<string, unknown>;
type Context = { ip?: string };
type Handler = (
  req: Request,
  body: Body,
  context?: Context,
) => Promise<Response>;

export function error(status: number, message: string) {
  return Response.json({ success: false, message }, { status });
}

export function unavailable() {
  return error(502, "Authentication service unavailable");
}

export function endpoint(method: "GET" | "POST", handle: Handler) {
  return async (req: Request, context?: Context) => {
    let response: Response;
    try {
      if (req.method !== method) {
        response = error(405, "Method not allowed");
        response.headers.set("Allow", method);
      } else if (method === "POST") {
        response = await post(req, handle, context);
      } else {
        response = await handle(req, {}, context);
      }
    } catch (cause) {
      response =
        cause instanceof DOMException && cause.name === "TimeoutError"
          ? error(504, "Authentication service timed out")
          : unavailable();
    }
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
}

async function post(req: Request, handle: Handler, context?: Context) {
  // Browsers supply Origin on POST. Non-browser clients may omit it.
  const origin = req.headers.get("origin");
  if (
    (origin !== null && origin !== new URL(req.url).origin) ||
    req.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return error(403, "Origin not allowed");
  }
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    return error(415, "Expected application/json");
  }
  if (Number(req.headers.get("content-length")) > 8192) {
    return error(413, "Request too large");
  }
  const raw = await req.text();
  if (raw.length > 8192) return error(413, "Request too large");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return error(400, "Invalid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return error(400, "Expected a JSON object");
  }
  return handle(req, body as Body, context);
}

export function emailOf(body: Body) {
  const email = typeof body.email === "string" ? body.email.trim() : "";
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? email
    : "";
}

export function validPassword(value: unknown): value is string {
  return (
    typeof value === "string" && value.length >= 12 && value.length <= 4096
  );
}

export function validOtp(value: unknown): value is string {
  return typeof value === "string" && /^\d{6}$/.test(value);
}

export function upstreamFailure(response: Response) {
  if (response.status === 429) {
    const result = error(429, "Too many requests. Please try again later.");
    const retry = response.headers.get("retry-after");
    if (retry) result.headers.set("Retry-After", retry);
    return result;
  }
  if (response.status >= 500 || response.status === 404) return unavailable();
}
