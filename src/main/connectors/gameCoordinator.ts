import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SecretStore } from '@/main/security/secretStore';
import type { SteamAccount } from '@/shared/types';

const execFileAsync = promisify(execFile);

export interface StorageUnitSnapshot {
  steamAssetId: string; name: string; items: Array<Record<string, unknown>>;
}

export class GameCoordinatorConnector {
  constructor(private readonly secrets: SecretStore) {}

  async isCs2Running() {
    if (process.platform !== 'win32') return false;
    const { stdout } = await execFileAsync('tasklist', ['/FI', 'IMAGENAME eq cs2.exe', '/FO', 'CSV', '/NH']);
    return /cs2\.exe/i.test(stdout);
  }

  async fetchStorageUnits(account: SteamAccount): Promise<StorageUnitSnapshot[]> {
    if (await this.isCs2Running()) throw new Error('Storage sync paused while CS2 is running');
    const refreshToken = this.secrets.get(`steam:${account.steamId}:refresh`);
    if (!refreshToken) throw new Error('Steam QR session required for storage sync');
    const SteamUser = (await import('steam-user')).default as any;
    const GlobalOffensive = (await import('globaloffensive')).default as any;
    const client = new SteamUser({ autoRelogin: false }); const cs = new GlobalOffensive(client);
    return await new Promise<StorageUnitSnapshot[]>((resolve, reject) => {
      const timeout = setTimeout(() => { client.logOff(); reject(new Error('CS2 Game Coordinator timed out')); }, 45_000);
      client.on('error', (error: Error) => { clearTimeout(timeout); reject(error); });
      client.on('loggedOn', () => client.gamesPlayed([730]));
      cs.on('connectedToGC', () => undefined);
      cs.on('inventoryLoaded', async () => {
        try {
          const units = (cs.inventory as Array<Record<string, unknown>>).filter((item) => Number(item.casket_contained_item_count ?? 0) >= 0 && item.casket_contained_item_count !== undefined);
          const result: StorageUnitSnapshot[] = [];
          for (const unit of units) {
            const items = await new Promise<Array<Record<string, unknown>>>((done, fail) => cs.getCasketContents(String(unit.id), (error: Error | null, values: Array<Record<string, unknown>>) => error ? fail(error) : done(values)));
            result.push({ steamAssetId: String(unit.id), name: String(unit.custom_name ?? `Storage Unit ${unit.id}`), items });
          }
          clearTimeout(timeout); client.logOff(); resolve(result);
        } catch (error) { clearTimeout(timeout); client.logOff(); reject(error); }
      });
      client.logOn({ refreshToken });
    });
  }
}
