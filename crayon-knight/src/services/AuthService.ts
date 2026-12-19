import type {
  AuthResponse,
  AuthState,
  AuthUser,
  SessionResponse,
} from "@/types/auth.types";

export class AuthService {
  private readonly baseUrl = "/api/auth";

  private state: AuthState = {
    status: "checking",
  };
  private restoreTask?: Promise<AuthState>;
  private sessionQueue: Promise<unknown> = Promise.resolve();

  public get authState(): Readonly<AuthState> {
    return this.state;
  }

  public get isAuthenticated(): boolean {
    return this.state.status === "authenticated";
  }

  public get currentUser(): AuthUser | null {
    return this.state.status === "authenticated" ? this.state.user : null;
  }

  private async request(
    endpoint: string,
    method: "GET" | "POST",
    body?: Record<string, unknown>,
  ): Promise<AuthResponse & { user?: unknown }> {
    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method,
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
        signal: AbortSignal.timeout(15000),
      });

      const data: unknown = await response.json().catch((error) => {
        if (error instanceof SyntaxError) return null;
        throw error;
      });
      const message =
        data &&
        typeof data === "object" &&
        "message" in data &&
        typeof data.message === "string"
          ? data.message
          : undefined;

      if (
        !response.ok ||
        !data ||
        typeof data !== "object" ||
        !("success" in data) ||
        data.success !== true
      ) {
        return {
          success: false,
          status: response.ok ? 502 : response.status,
          message: message ?? "Authentication failed",
        };
      }

      if ("user" in data) return { success: true, user: data.user };
      return message === undefined
        ? { success: true }
        : { success: true, message };
    } catch (error) {
      const timedOut =
        error instanceof DOMException && error.name === "TimeoutError";

      return {
        success: false,
        status: 0,
        message: timedOut
          ? "Request timed out. Please try again."
          : "Unable to connect to the server.",
      };
    }
  }

  private isAuthUser(value: unknown): value is AuthUser {
    return (
      typeof value === "object" &&
      value !== null &&
      "id" in value &&
      typeof value.id === "string" &&
      value.id.trim().length > 0 &&
      "email" in value &&
      typeof value.email === "string" &&
      value.email.trim().length > 0
    );
  }

  private async sessionRequest(
    endpoint: "/me" | "/refresh" | "/login" | "/verify",
    body?: Record<string, string>,
  ): Promise<SessionResponse> {
    const result = await this.request(
      endpoint,
      endpoint === "/me" ? "GET" : "POST",
      body,
    );
    if (!result.success) return result;
    if (!this.isAuthUser(result.user)) {
      return {
        success: false,
        status: 502,
        message: "Invalid session response",
      };
    }
    const { id, email } = result.user;
    return { success: true, user: { id, email } };
  }

  // Cookie changes must finish in order, even if a scene closes mid-request.
  private inSessionOrder<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.sessionQueue.then(operation, operation);
    this.sessionQueue = task;
    return task;
  }

  public restoreSession(): Promise<AuthState> {
    if (this.restoreTask && this.restoreTask === this.sessionQueue) {
      return this.restoreTask;
    }
    const task = this.inSessionOrder(async () => {
      try {
        this.state = { status: "checking" };
        let result = await this.sessionRequest("/me");
        if (!result.success && result.status === 401) {
          result = await this.sessionRequest("/refresh");
        }
        if (result.success) {
          this.state = { status: "authenticated", user: result.user };
        } else {
          this.state = {
            status: result.status === 401 ? "guest" : "unavailable",
          };
        }
        return this.state;
      } finally {
        if (this.restoreTask === task) this.restoreTask = undefined;
      }
    });
    this.restoreTask = task;
    return task;
  }

  public signup(email: string, password: string): Promise<AuthResponse> {
    return this.request("/signup", "POST", {
      email: email.trim(),
      password,
    });
  }

  private signIn(
    endpoint: "/login" | "/verify",
    body: Record<string, string>,
  ): Promise<SessionResponse> {
    return this.inSessionOrder(async () => {
      const result = await this.sessionRequest(endpoint, body);
      if (result.success) {
        this.state = { status: "authenticated", user: result.user };
      }
      return result;
    });
  }

  public login(email: string, password: string): Promise<SessionResponse> {
    return this.signIn("/login", { email: email.trim(), password });
  }

  public verify(email: string, otp: string): Promise<SessionResponse> {
    return this.signIn("/verify", { email: email.trim(), otp });
  }

  public resend(email: string): Promise<AuthResponse> {
    return this.request("/resend", "POST", {
      email: email.trim(),
    });
  }

  public logout(): Promise<AuthResponse> {
    return this.inSessionOrder(async () => {
      const result = await this.request("/logout", "POST");
      this.state = { status: result.success ? "guest" : "unavailable" };
      return result;
    });
  }

  public forgotPassword(email: string): Promise<AuthResponse> {
    return this.request("/forgot-password", "POST", {
      email: email.trim(),
    });
  }

  public verifyRecovery(email: string, otp: string): Promise<AuthResponse> {
    return this.inSessionOrder(() =>
      this.request("/verify-recovery", "POST", {
        email: email.trim(),
        otp,
      }),
    );
  }

  public resetPassword(password: string): Promise<AuthResponse> {
    return this.inSessionOrder(async () => {
      const result = await this.request("/reset-password", "POST", {
        password,
      });
      if (result.success) this.state = { status: "guest" };
      return result;
    });
  }
}

export const authService = new AuthService();
