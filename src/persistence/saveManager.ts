import type { ContentRegistries } from '../content/registry.ts';
import type { IStorageAdapter } from '../platform/types.ts';
import type { SimState } from '../sim/state.ts';
import type { WorldGeneratorFn, WorldStateFactoryFn } from '../world/types.ts';
import {
  encodeStateToV3Payload,
  exportSaveCodeAsync,
  importSaveCodeAsync,
  parseAnySaveJson,
} from './codec.ts';
import {
  LEGACY_BACKUP_KEY,
  LEGACY_SAVE_KEY_V1,
  LEGACY_SAVE_KEY_V2,
  SAVE_BACKUP_KEY_V3,
  SAVE_KEY_V3,
} from './schema.ts';

function looksLikeSavePayload(raw: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && (trimmed.startsWith('{') || trimmed.startsWith('HH'));
}

/**
 * Headless save manager operating strictly through IStorageAdapter.
 * Maintains a two-slot active + backup ring for v3 saves, transparently
 * auto-migrates legacy v2/v1 keys on boot with an archival safety backup,
 * and ensures clearActive() also removes legacy keys so Reset Homestead
 * never re-migrates on reload.
 */
export class SaveManager {
  constructor(
    private readonly storage: IStorageAdapter,
    private readonly content: ContentRegistries,
    private readonly generateWorld: WorldGeneratorFn,
    private readonly createWorld: WorldStateFactoryFn,
  ) {}

  async saveActive(state: SimState): Promise<boolean> {
    try {
      const payload = encodeStateToV3Payload(state);
      const serialized = JSON.stringify(payload);

      // Rotate previous active slot into backup ring before overwriting active
      try {
        const previousActive = await this.storage.read(SAVE_KEY_V3);
        if (looksLikeSavePayload(previousActive)) {
          await this.storage.write(SAVE_BACKUP_KEY_V3, previousActive!);
        }
      } catch {
        // Best-effort backup rotation; continue saving active slot
      }

      await this.storage.write(SAVE_KEY_V3, serialized);
      return true;
    } catch {
      return false;
    }
  }

  async loadActive(): Promise<{ state: SimState; migratedFrom?: 1 | 2 } | null> {
    // 1. Primary v3 active slot
    try {
      const rawActive = await this.storage.read(SAVE_KEY_V3);
      if (rawActive !== null) {
        const parsed = parseAnySaveJson(
          rawActive,
          this.content,
          this.generateWorld,
          this.createWorld,
        );
        if (parsed) return parsed;
      }
    } catch {
      // Fall through to backup slot
    }

    // 2. Backup v3 ring slot (crash-safe recovery)
    try {
      const rawBackup = await this.storage.read(SAVE_BACKUP_KEY_V3);
      if (rawBackup !== null) {
        const parsed = parseAnySaveJson(
          rawBackup,
          this.content,
          this.generateWorld,
          this.createWorld,
        );
        if (parsed) return parsed;
      }
    } catch {
      // Fall through to legacy migration
    }

    // 3. Auto-migrate legacy v2 key on boot (sync store first, then async fallback)
    const legacyV2Raw = await this.readLegacyKeySafe(LEGACY_SAVE_KEY_V2);
    if (legacyV2Raw !== null) {
      const migrated = parseAnySaveJson(
        legacyV2Raw,
        this.content,
        this.generateWorld,
        this.createWorld,
      );
      if (migrated) {
        await this.backupLegacyAndPersistMigrated(legacyV2Raw, migrated.state);
        return {
          state: migrated.state,
          migratedFrom: migrated.migratedFrom ?? 2,
        };
      }
    }

    // 4. Auto-migrate legacy v1 key on boot
    const legacyV1Raw = await this.readLegacyKeySafe(LEGACY_SAVE_KEY_V1);
    if (legacyV1Raw !== null) {
      const migrated = parseAnySaveJson(
        legacyV1Raw,
        this.content,
        this.generateWorld,
        this.createWorld,
      );
      if (migrated) {
        await this.backupLegacyAndPersistMigrated(legacyV1Raw, migrated.state);
        return {
          state: migrated.state,
          migratedFrom: migrated.migratedFrom ?? 1,
        };
      }
    }

    return null;
  }

  async hasActiveSave(): Promise<boolean> {
    try {
      if (looksLikeSavePayload(await this.storage.read(SAVE_KEY_V3))) return true;
    } catch {
      // Continue probing
    }
    try {
      if (looksLikeSavePayload(await this.storage.read(SAVE_BACKUP_KEY_V3))) return true;
    } catch {
      // Continue probing
    }
    if (looksLikeSavePayload(await this.readLegacyKeySafe(LEGACY_SAVE_KEY_V2))) return true;
    if (looksLikeSavePayload(await this.readLegacyKeySafe(LEGACY_SAVE_KEY_V1))) return true;
    return false;
  }

  /**
   * Clears v3 active & backup slots AND removes legacy v2/v1 keys so
   * Reset Homestead never resurrects an old save on next boot.
   * Archival `hollow_hearth_legacy_backup` is intentionally preserved.
   */
  async clearActive(): Promise<void> {
    try {
      await this.storage.remove(SAVE_KEY_V3);
    } catch {
      // Ignore storage errors
    }
    try {
      await this.storage.remove(SAVE_BACKUP_KEY_V3);
    } catch {
      // Ignore storage errors
    }
    try {
      this.storage.removeLegacySync(LEGACY_SAVE_KEY_V2);
    } catch {
      // Ignore storage errors
    }
    try {
      this.storage.removeLegacySync(LEGACY_SAVE_KEY_V1);
    } catch {
      // Ignore storage errors
    }
    try {
      await this.storage.remove(LEGACY_SAVE_KEY_V2);
    } catch {
      // Ignore storage errors
    }
    try {
      await this.storage.remove(LEGACY_SAVE_KEY_V1);
    } catch {
      // Ignore storage errors
    }
  }

  async exportCode(state: SimState): Promise<string> {
    return exportSaveCodeAsync(state);
  }

  async importCode(code: string): Promise<{ state: SimState; migratedFrom?: 1 | 2 } | null> {
    return importSaveCodeAsync(code, this.content, this.generateWorld, this.createWorld);
  }

  private async readLegacyKeySafe(key: string): Promise<string | null> {
    try {
      const syncVal = this.storage.readLegacySync(key);
      if (syncVal !== null) return syncVal;
    } catch {
      // Ignore sync read errors
    }
    try {
      return await this.storage.read(key);
    } catch {
      return null;
    }
  }

  private async backupLegacyAndPersistMigrated(rawLegacy: string, state: SimState): Promise<void> {
    try {
      await this.storage.write(LEGACY_BACKUP_KEY, rawLegacy);
    } catch {
      // Ignore backup write errors
    }
    await this.saveActive(state);
  }
}
