export interface AuthUser {
  id: string;
  email: string;
}

export interface AuthError {
  success: false;
  message: string;
  status: number;
}

export type AuthResponse =
  | {
      success: true;
      message?: string;
    }
  | AuthError;

export type SessionResponse =
  | {
      success: true;
      user: AuthUser;
    }
  | AuthError;

export type AuthState =
  | { status: "checking" }
  | { status: "guest" }
  | { status: "authenticated"; user: AuthUser }
  | { status: "unavailable" };
