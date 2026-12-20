import type { AuthError } from "@/types/auth.types";

export interface PlayerProfile {
  username: string | null;
  avatarId: number;
}

export interface CloudSave {
  highScore: number;
  updatedAt: string;
}

export type PlayerResult<T> =
  | {
      success: true;
      data: T;
    }
  | AuthError;
