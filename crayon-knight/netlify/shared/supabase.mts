type SupabaseRequestOptions = {
  method: "GET" | "POST" | "PUT" | "PATCH";
  body?: Record<string, unknown>;
  accessToken?: string;
  returnRows?: boolean;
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

type PlayerTable = "ck_player_profiles" | "ck_player_saves";

type PlayerWrite =
  | {
      method: "POST";
      body: Record<string, unknown>;
    }
  | {
      method: "PATCH";
      userId: string;
      body: Record<string, unknown>;
    };

export function playerRequest(
  table: PlayerTable,
  accessToken: string,
  write?: PlayerWrite,
): Promise<Response> {
  const path = `/rest/v1/${table}`;

  if (!write) {
    const columns =
      table === "ck_player_profiles"
        ? "user_id,username,avatar_id"
        : "user_id,high_score,updated_at";

    return request(`${path}?select=${columns}&limit=1`, {
      method: "GET",
      accessToken,
    });
  }

  const url =
    write.method === "PATCH"
      ? `${path}?user_id=eq.${encodeURIComponent(write.userId)}`
      : path;

  return request(url, {
    method: write.method,
    accessToken,
    body: write.body,
    returnRows: table === "ck_player_profiles",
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
  if (options.returnRows) {
    headers.set("Prefer", "return=representation");
  }
  return fetch(supabaseUrl + path, {
    redirect: "error",
    method: options.method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
}
