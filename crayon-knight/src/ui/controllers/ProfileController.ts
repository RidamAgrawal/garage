import { authService } from "@/services/AuthService";
import { playerService } from "@/services/PlayerService";
import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";

export class ProfileController {
  private readonly owner = authService.currentUser?.id;

  username = "";
  avatarId = 1;
  ready = false;
  busy = false;
  message = "";

  get accountChanged() {
    return !this.owner || authService.currentUser?.id !== this.owner;
  }

  private finish() {
    this.busy = false;

    if (this.accountChanged) {
      this.ready = false;
      this.username = "";
      this.avatarId = 1;
      EventBus.emit(EventKeys.AUTH_STATE_CHANGED, authService.authState);
    }
  }

  async load() {
    if (this.busy) return;
    if (this.accountChanged) return this.finish();

    this.busy = true;
    this.ready = false;
    this.message = "Loading...";

    try {
      const result = await playerService.getProfile();

      if (!result.success) {
        this.message = result.message;
        return;
      }

      this.username = result.data?.username ?? "";
      this.avatarId = result.data?.avatarId ?? 1;
      this.ready = true;
      this.message = "Choose your avatar";
    } finally {
      this.finish();
    }
  }

  async save(name: string) {
    if (this.busy || !this.ready) return;
    if (this.accountChanged) return this.finish();

    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) {
      this.message = "Use 3-20 letters, numbers or underscores.";
      return;
    }

    this.busy = true;
    this.message = "Saving...";

    try {
      const result = await playerService.updateProfile(name, this.avatarId);
      if (result.success) this.username = name;
      this.message = result.success ? "Profile saved!" : result.message;
    } finally {
      this.finish();
    }
  }
}
