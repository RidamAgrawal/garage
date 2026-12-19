type SupabaseRequestOptions = {
  method: "GET" | "POST" | "PUT";
  body?: Record<string, unknown>;
  accessToken?: string;
};

export function supabaseRequest(
  endpoint: string,
  options: SupabaseRequestOptions,
): Promise<Response> {
  return request(`/auth/v1${endpoint}`, options);
}

export function recoveryGrant(
  action: "issue" | "consume",
  accessToken: string,
  nonce: string,
) {
  return request(`/rest/v1/rpc/${action}_ck_recovery`, {
    method: "POST",
    accessToken,
    body: { nonce },
  });
}

async function request(path: string, options: SupabaseRequestOptions) {
  const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!supabaseUrl || !publishableKey) {
    throw new Error("Supabase configuration missing");
  }
  const headers = new Headers({
    apikey: publishableKey,
    "Content-Type": "application/json",
  });
  if (options.accessToken) {
    headers.set("Authorization", `Bearer ${options.accessToken}`);
  }
  return fetch(supabaseUrl + path, {
    redirect: "error",
    method: options.method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
}
