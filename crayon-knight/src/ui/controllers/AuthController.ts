import { authService } from "@/services/AuthService";
import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import type { AuthResponse, AuthState } from "@/types/auth.types";

type EntryMode = "login" | "signup" | "forgot-password";

export type AuthMode =
  EntryMode | "verify-signup" | "verify-recovery" | "reset-password";

export class AuthController {
  private currentMode: AuthMode = "login";
  private loading: "request" | "oauth" | null = null;
  private pendingEmail = "";
  private errorMessage = "";
  private successMessage = "";
  private resendAvailableAt = 0;

  public get mode(): AuthMode {
    return this.currentMode;
  }

  public get isLoading(): boolean {
    return this.loading !== null;
  }

  public get email(): string {
    return this.pendingEmail;
  }

  public get error(): string {
    return this.errorMessage;
  }

  public get message(): string {
    return this.successMessage;
  }

  public get authState(): Readonly<AuthState> {
    return authService.authState;
  }

  public startOAuth(provider: "google" | "facebook"): boolean {
    if (this.loading || this.currentMode !== "login") return false;

    this.loading = "oauth";
    this.clearFeedback();

    try {
      window.location.assign(`/api/auth/oauth/start?provider=${provider}`);
      return true;
    } catch {
      this.loading = null;

      const name = provider === "google" ? "Google" : "Facebook";
      return this.fail(`Unable to open ${name} sign-in. Please try again.`);
    }
  }

  public resetOAuth(): boolean {
    if (this.loading !== "oauth") return false;

    this.loading = null;
    return true;
  }

  public consumeOAuthNotice(): string {
    const { location, history } = window;
    const { hash, pathname, search } = location;
    if (hash !== "#oauth-cancelled" && hash !== "#oauth-error") return "";

    history.replaceState(history.state, "", pathname + search);
    return hash === "#oauth-cancelled"
      ? "Sign-in was cancelled."
      : "Unable to sign in. Please try again.";
  }

  public setMode(mode: EntryMode): void {
    if (this.loading) return;

    this.leaveVerification(mode);
    this.clearFeedback();
  }

  private leaveVerification(mode: EntryMode = "login"): void {
    this.currentMode = mode;
    this.pendingEmail = "";
    this.resendAvailableAt = 0;
  }

  private clearFeedback(): void {
    this.errorMessage = "";
    this.successMessage = "";
  }

  private fail(message: string): false {
    this.successMessage = "";
    this.errorMessage = message;
    return false;
  }

  private validEmail(value: string): boolean {
    const email = value.trim();
    if (!email) return this.fail("Enter your email");
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return this.fail("Enter a valid email address");
    }
    return true;
  }

  private validPassword(password: string, confirmation: string): boolean {
    if (password.length < 12) return this.fail("Use at least 12 characters");
    if (password.length > 4096) return this.fail("Password is too long");
    if (password !== confirmation) return this.fail("Passwords do not match");
    return true;
  }

  private async execute(
    operation: () => Promise<AuthResponse>,
  ): Promise<boolean> {
    if (this.loading) return false;

    this.loading = "request";
    this.clearFeedback();

    try {
      const result = await operation();

      if (!result.success) return this.fail(result.message);

      this.successMessage = result.message ?? "";

      return true;
    } finally {
      this.loading = null;
    }
  }

  private notifyAuthChanged(): void {
    EventBus.emit(EventKeys.AUTH_STATE_CHANGED, authService.authState);
  }

  public async login(email: string, password: string): Promise<boolean> {
    if (this.loading) return false;

    if (!this.validEmail(email)) return false;
    if (!password) return this.fail("Enter your password");

    const success = await this.execute(() =>
      authService.login(email, password),
    );

    if (success) {
      this.leaveVerification();
      this.notifyAuthChanged();
    }

    return success;
  }

  public async signup(
    email: string,
    password: string,
    confirmPassword: string,
  ): Promise<boolean> {
    if (this.loading) return false;

    if (!this.validEmail(email)) return false;
    if (!this.validPassword(password, confirmPassword)) return false;

    const success = await this.execute(() =>
      authService.signup(email, password),
    );

    if (success) {
      this.pendingEmail = email.trim();
      this.currentMode = "verify-signup";
      this.startResendCooldown();
    }

    return success;
  }

  private startResendCooldown(): void {
    this.resendAvailableAt = Date.now() + 60_000;
  }

  public get resendSecondsRemaining(): number {
    return Math.max(0, Math.ceil((this.resendAvailableAt - Date.now()) / 1000));
  }

  public get canResend(): boolean {
    return (
      !this.loading &&
      (this.currentMode === "verify-signup" ||
        this.currentMode === "verify-recovery") &&
      this.pendingEmail !== "" &&
      this.resendSecondsRemaining === 0
    );
  }

  public async resendOtp(): Promise<boolean> {
    if (!this.canResend) return false;
    const success = await this.execute(() =>
      this.currentMode === "verify-signup"
        ? authService.resend(this.pendingEmail)
        : authService.forgotPassword(this.pendingEmail),
    );
    if (success) this.startResendCooldown();
    return success;
  }

  public async verifyOtp(otp: string): Promise<boolean> {
    if (this.loading || !this.pendingEmail) return false;

    if (!/^\d{6}$/.test(otp)) {
      return this.fail("Enter a six-digit code");
    }

    if (this.currentMode === "verify-signup") {
      const success = await this.execute(() =>
        authService.verify(this.pendingEmail, otp),
      );

      if (success) {
        this.leaveVerification();
        this.notifyAuthChanged();
      }

      return success;
    }

    if (this.currentMode === "verify-recovery") {
      const success = await this.execute(() =>
        authService.verifyRecovery(this.pendingEmail, otp),
      );

      if (success) {
        this.currentMode = "reset-password";
      }

      return success;
    }

    return false;
  }

  public async forgotPassword(email: string): Promise<boolean> {
    if (this.loading) return false;

    if (!this.validEmail(email)) return false;

    const success = await this.execute(() => authService.forgotPassword(email));

    if (success) {
      this.pendingEmail = email.trim();
      this.currentMode = "verify-recovery";
      this.startResendCooldown();
    }

    return success;
  }

  public async resetPassword(
    password: string,
    confirmPassword: string,
  ): Promise<boolean> {
    if (this.loading || this.currentMode !== "reset-password") return false;
    if (!this.validPassword(password, confirmPassword)) return false;

    const success = await this.execute(async () => {
      const result = await authService.resetPassword(password);
      // The backend consumes the grant before submitting a valid password.
      if (!result.success && (result.status === 401 || result.status === 400)) {
        this.currentMode = "verify-recovery";
      }
      return result;
    });

    if (success) {
      this.leaveVerification();
      this.notifyAuthChanged();
    }

    return success;
  }

  public async logout(): Promise<boolean> {
    if (this.loading) return false;

    const success = await this.execute(() => authService.logout());

    this.leaveVerification();
    this.notifyAuthChanged();

    return success;
  }

  public async restoreSession(): Promise<void> {
    if (this.loading) return;
    this.loading = "request";
    try {
      await authService.restoreSession();
    } finally {
      this.loading = null;
    }
    this.notifyAuthChanged();
  }
}
