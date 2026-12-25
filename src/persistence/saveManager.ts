import type { ContentRegistries } from '../content/registry.ts';
import type { IStorageAdapter } from '../platform/types.ts';
import type { SimState } from '../sim/types.ts';
import type { WorldGeneratorFn, WorldStateFactoryFn } from '../world/types.ts';
import {
  encodeStateToV5Payload,
  exportSaveCodeAsync,
  importSaveCodeAsync,
  parseAnySaveJson,
  type MigratedSourceVersion,
} from './codec.ts';
import {
  LEGACY_BACKUP_KEY,
  LEGACY_SAVE_KEY_V1,
  LEGACY_SAVE_KEY_V2,
  SAVE_BACKUP_KEY_V3,
  SAVE_BACKUP_KEY_V4,
  SAVE_BACKUP_KEY_V5,
  SAVE_KEY_V3,
  SAVE_KEY_V4,
  SAVE_KEY_V5,
} from './schema.ts';

function looksLikeSavePayload(raw: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && (trimmed.startsWith('{') || trimmed.startsWith('HH'));
}

/**
 * Headless Rev 5.0 save manager operating strictly through IStorageAdapter.
 * Maintains a crash-safe two-slot active + backup ring for v5 saves, transparently
 * auto-migrates legacy v4/v3/v2/v1 keys on boot with an archival safety backup,
 * and ensures clearActive() removes v5, v4, v3, v2, and v1 slots so Reset Homestead
 * never resurrects an older save on next boot.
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
      const payload = encodeStateToV5Payload(state, {
        generateWorld: this.generateWorld,
        content: this.content,
      });
      const serialized = JSON.stringify(payload);

      // Rotate previous active slot into backup ring before overwriting active
      try {
        const previousActive = await this.storage.read(SAVE_KEY_V5);
        if (looksLikeSavePayload(previousActive)) {
          await this.storage.write(SAVE_BACKUP_KEY_V5, previousActive!);
        }
      } catch {
        // Best-effort backup rotation; continue saving active slot
      }

      await this.storage.write(SAVE_KEY_V5, serialized);
      return true;
    } catch {
      return false;
    }
  }

  async loadActive(): Promise<{ state: SimState; migratedFrom?: MigratedSourceVersion } | null> {
    // 1. Primary v5 active slot
    try {
      const rawActive = await this.storage.read(SAVE_KEY_V5);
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

    // 2. Backup v5 ring slot (crash-safe recovery)
    try {
      const rawBackup = await this.storage.read(SAVE_BACKUP_KEY_V5);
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
      // Fall through to v4/v3/v2/v1 auto-migration
    }

    // 3. Auto-migrate Rev 4.0 active & backup slots on boot
    for (const v4Key of [SAVE_KEY_V4, SAVE_BACKUP_KEY_V4]) {
      const rawV4 = await this.readLegacyKeySafe(v4Key);
      if (rawV4 !== null) {
        const migrated = parseAnySaveJson(
          rawV4,
          this.content,
          this.generateWorld,
          this.createWorld,
        );
        if (migrated) {
          await this.backupLegacyAndPersistMigrated(rawV4, migrated.state);
          return {
            state: migrated.state,
            migratedFrom: migrated.migratedFrom ?? 4,
          };
        }
      }
    }

    // 4. Auto-migrate Rev 3.0 active & backup slots on boot
    for (const v3Key of [SAVE_KEY_V3, SAVE_BACKUP_KEY_V3]) {
      const rawV3 = await this.readLegacyKeySafe(v3Key);
      if (rawV3 !== null) {
        const migrated = parseAnySaveJson(
          rawV3,
          this.content,
          this.generateWorld,
          this.createWorld,
        );
        if (migrated) {
          await this.backupLegacyAndPersistMigrated(rawV3, migrated.state);
          return {
            state: migrated.state,
            migratedFrom: migrated.migratedFrom ?? 3,
          };
        }
      }
    }

    // 5. Auto-migrate legacy v2 key on boot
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

    // 6. Auto-migrate legacy v1 key on boot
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
    for (const key of [
      SAVE_KEY_V5,
      SAVE_BACKUP_KEY_V5,
      SAVE_KEY_V4,
      SAVE_BACKUP_KEY_V4,
      SAVE_KEY_V3,
      SAVE_BACKUP_KEY_V3,
    ]) {
      try {
        if (looksLikeSavePayload(await this.storage.read(key))) return true;
      } catch {
        // Continue probing
      }
    }
    if (looksLikeSavePayload(await this.readLegacyKeySafe(LEGACY_SAVE_KEY_V2))) return true;
    if (looksLikeSavePayload(await this.readLegacyKeySafe(LEGACY_SAVE_KEY_V1))) return true;
    return false;
  }

  /**
   * Clears v5, v4 & v3 active/backup slots AND removes legacy v2/v1 keys so
   * Reset Homestead never resurrects an old save on next boot.
   * Archival `hollow_hearth_legacy_backup` is intentionally preserved.
   */
  async clearActive(): Promise<void> {
    const asyncKeys = [
      SAVE_KEY_V5,
      SAVE_BACKUP_KEY_V5,
      SAVE_KEY_V4,
      SAVE_BACKUP_KEY_V4,
      SAVE_KEY_V3,
      SAVE_BACKUP_KEY_V3,
      LEGACY_SAVE_KEY_V2,
      LEGACY_SAVE_KEY_V1,
    ];
    for (const key of asyncKeys) {
      try {
        await this.storage.remove(key);
      } catch {
        // Ignore storage errors
      }
    }

    const syncKeys = [
      SAVE_KEY_V4,
      SAVE_BACKUP_KEY_V4,
      SAVE_KEY_V3,
      SAVE_BACKUP_KEY_V3,
      LEGACY_SAVE_KEY_V2,
      LEGACY_SAVE_KEY_V1,
    ];
    for (const key of syncKeys) {
      try {
        this.storage.removeLegacySync(key);
      } catch {
        // Ignore storage errors
      }
    }
  }

  async exportCode(state: SimState): Promise<string> {
    return exportSaveCodeAsync(state, {
      generateWorld: this.generateWorld,
      content: this.content,
    });
  }

  async importCode(
    code: string,
  ): Promise<{ state: SimState; migratedFrom?: MigratedSourceVersion } | null> {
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
