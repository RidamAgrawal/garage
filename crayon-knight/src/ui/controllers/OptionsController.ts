import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import { storageService } from "@/services/StorageService";
import type { PersistedData } from "@/services/StorageService";

export class OptionsController {
  settings: PersistedData = storageService.load();

  update(
    values: Partial<Pick<PersistedData, "musicVolume" | "sfxVolume" | "muted">>,
  ): void {
    this.settings = storageService.save(values);
    EventBus.emit(EventKeys.AUDIO_SETTINGS_CHANGED, this.settings);
  }
}
