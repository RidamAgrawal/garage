import { authService } from "@/services/AuthService";
import type { AuthError } from "@/types/auth.types";
import type {
  CloudSave,
  PlayerProfile,
  PlayerResult,
} from "@/types/player.types";

function fail(status: number, message: string): AuthError {
  return { success: false, status, message };
}

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function profile(v: unknown): PlayerProfile | undefined {
  if (!record(v)) return;

  const { username, avatarId } = v;

  if (
    username !== null &&
    (typeof username !== "string" || !/^[A-Za-z0-9_]{3,20}$/.test(username))
  ) {
    return;
  }

  if (
    typeof avatarId !== "number" ||
    !Number.isInteger(avatarId) ||
    avatarId < 1 ||
    avatarId > 28
  ) {
    return;
  }

  return { username, avatarId };
}

function save(v: unknown): CloudSave | undefined {
  if (!record(v)) return;

  const { highScore, updatedAt } = v;

  if (
    typeof highScore !== "number" ||
    !Number.isInteger(highScore) ||
    highScore < 0 ||
    highScore > 2_147_483_647
  ) {
    return;
  }

  if (
    typeof updatedAt !== "string" ||
    !Number.isFinite(Date.parse(updatedAt))
  ) {
    return;
  }

  return { highScore, updatedAt };
}

export class PlayerService {
  private async request<T>(
    path: string,
    parse: (json: Record<string, unknown>) => T | undefined,
    body?: Record<string, unknown>,
  ): Promise<PlayerResult<T>> {
    const userId = authService.currentUser?.id;

    if (!userId) {
      return authService.authState.status === "guest"
        ? fail(401, "Sign in required")
        : fail(503, "Session unavailable");
    }

    const send = () =>
      fetch("/api/player/" + path, {
        method: body ? "POST" : "GET",
        credentials: "same-origin",
        redirect: "error",
        headers: body
          ? {
              "Content-Type": "application/json",
              ...(path === "score" ? { "X-Run-Owner": userId } : {}),
            }
          : undefined,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });

    try {
      let res = await send();

      if (res.status === 401) {
        const state = await authService.restoreSession();

        if (state.status === "unavailable") {
          return fail(503, "Session unavailable");
        }

        if (state.status !== "authenticated" || state.user.id !== userId) {
          return fail(401, "Session changed");
        }

        res = await send();
      }

      const json: unknown = await res.json().catch((err) => {
        if (err instanceof SyntaxError) return null;
        throw err;
      });

      if (authService.authState.status === "checking") {
        await authService.restoreSession();
      }

      if (authService.authState.status === "unavailable") {
        return fail(503, "Session unavailable");
      }

      if (authService.currentUser?.id !== userId) {
        return fail(401, "Session changed");
      }

      if (!res.ok) {
        const message =
          record(json) && typeof json.message === "string"
            ? json.message
            : "Player request failed";

        return fail(res.status, message);
      }

      const data =
        record(json) && json.success === true ? parse(json) : undefined;

      return data === undefined
        ? fail(502, "Invalid player response")
        : { success: true, data };
    } catch (err) {
      const timeout =
        err instanceof DOMException && err.name === "TimeoutError";

      return fail(0, timeout ? "Request timed out" : "Unable to connect");
    }
  }

  public getProfile() {
    return this.request("profile", (r) =>
      r.profile === null ? null : profile(r.profile),
    );
  }

  public updateProfile(username: string, avatarId: number) {
    return this.request(
      "profile/update",
      (r) => {
        const p = profile(r.profile);

        return p && p.username === username && p.avatarId === avatarId
          ? p
          : undefined;
      },
      { username, avatarId },
    );
  }

  public getSave() {
    return this.request("save", (r) => (r.save === null ? null : save(r.save)));
  }

  public submitScore(score: number) {
    return this.request(
      "score",
      (r) => {
        const s = save(r.save);

        return s && s.highScore >= score ? s : undefined;
      },
      { score },
    );
  }
}

export const playerService = new PlayerService();
