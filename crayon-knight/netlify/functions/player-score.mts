import { readCookie } from "../shared/cookies.mts";
import { endpoint, error, upstreamFailure } from "../shared/http.mts";
import { player } from "../shared/session.mts";
import { playerRequest, supabaseRequest } from "../shared/supabase.mts";

const table = "ck_player_saves";

function validScore(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 2_147_483_647
  );
}

function saveError(res: Response) {
  if (res.status === 401) return error(401, "Session expired");
  if (res.status === 403) return error(403, "Save access denied");

  const failure = upstreamFailure(res);

  return failure?.status === 429
    ? failure
    : error(502, "Cloud save unavailable");
}

async function readSave(token: string, owner: string) {
  const res = await playerRequest(table, token);

  if (!res.ok) return saveError(res);

  const rows: unknown = await res.json();

  if (!Array.isArray(rows) || rows.length > 1) {
    return error(502, "Invalid cloud save");
  }

  if (rows.length === 0) return null;

  const {
    user_id: userId,
    high_score: highScore,
    updated_at: updatedAt,
  } = rows[0] ?? {};

  if (
    typeof userId !== "string" ||
    userId !== owner ||
    !validScore(highScore) ||
    typeof updatedAt !== "string" ||
    !Number.isFinite(Date.parse(updatedAt))
  ) {
    return error(502, "Invalid cloud save");
  }

  return { userId, highScore, updatedAt };
}

export default endpoint("POST", async (req, body) => {
  const token = readCookie(req, "ck_access");

  if (!token) return error(401, "Sign in required");

  const { score } = body;

  if (Object.keys(body).length !== 1 || !validScore(score)) {
    return error(400, "Invalid score");
  }

  const expected = req.headers.get("X-Run-Owner");

  if (!expected) {
    return error(400, "Missing run owner");
  }

  const auth = await supabaseRequest("/user", {
    method: "GET",
    accessToken: token,
  });

  if (!auth.ok) {
    return upstreamFailure(auth) ?? error(401, "Session expired");
  }

  const user = player(await auth.json());

  if (!user?.id) {
    return error(502, "Invalid session response");
  }

  if (user.id !== expected) {
    return error(409, "Session changed");
  }

  const data = { high_score: score };

  let save = await readSave(token, user.id);
  if (save === null) {
    const insert = await playerRequest(table, token, {
      method: "POST",
      body: data,
    });

    if (!insert.ok) {
      if (insert.status !== 409 || (await insert.json())?.code !== "23505") {
        return saveError(insert);
      }
    }

    save = await readSave(token, user.id);
  }

  if (save instanceof Response) return save;

  if (!save) {
    return error(502, "Could not confirm save");
  }
  if (score > save.highScore) {
    const update = await playerRequest(table, token, {
      method: "PATCH",
      userId: save.userId,
      body: data,
    });

    if (!update.ok) return saveError(update);

    save = await readSave(token, user.id);

    if (save instanceof Response) return save;
  }
  if (!save || save.highScore < score) {
    return error(502, "Could not confirm save");
  }

  const { highScore, updatedAt } = save;

  return Response.json({
    success: true,
    save: { highScore, updatedAt },
  });
});

export const config = {
  path: "/api/player/score",
};
