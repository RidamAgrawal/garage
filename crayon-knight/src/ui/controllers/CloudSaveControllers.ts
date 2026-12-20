import { authService } from "@/services/AuthService";
import { playerService } from "@/services/PlayerService";
import { storageService } from "@/services/StorageService";

export class CloudSaveController {
  best: number | null = null;
  busy = false;
  message = "";
  failure: "retry" | "session" | null = null;

  constructor(
    private readonly ownerId: string | null,
    readonly score: number,
  ) {}

  async save(): Promise<void> {
    if (this.busy || this.best !== null || this.failure === "session") return;

    this.message = "";
    this.failure = null;

    // Guest run
    if (this.ownerId === null) {
      storageService.updateHighScore(this.score);

      const best = storageService.load().highScore;

      if (Number.isInteger(best) && best >= this.score) {
        this.best = best;
      } else {
        this.message = "Local save unavailable.";
      }

      return;
    }

    // Verify run ownership
    if (authService.currentUser?.id !== this.ownerId) {
      this.message = "Session changed. Score not submitted.";
      this.failure = "session";
      return;
    }

    // Cloud save
    this.busy = true;

    try {
      const result = await playerService.submitScore(this.score);

      if (
        authService.currentUser?.id !== this.ownerId ||
        (!result.success && [401, 409].includes(result.status))
      ) {
        this.failure = "session";
        this.message = "Session changed. Open Main Menu.";
      } else if (result.success) {
        this.best = result.data.highScore;
      } else if (result.status === 0 || result.status >= 500) {
        this.failure = "retry";
        this.message = "Save unconfirmed.";
      } else {
        this.message = result.message;
      }
    } finally {
      this.busy = false;
    }
  }
}
