import type { AppDatabase } from '@/main/db/database';
import type { SyncService } from '@/main/services/syncService';

export class Scheduler {
  private timers: NodeJS.Timeout[] = [];
  constructor(private readonly db: AppDatabase, private readonly sync: SyncService) {}
  start() {
    this.stop(); const settings = this.db.getSettings();
    this.timers.push(setInterval(() => this.syncPublicAccounts(), settings.publicSyncMinutes * 60_000));
    this.timers.push(setInterval(() => void this.sync.syncPrices(), settings.priceSyncMinutes * 60_000));
  }
  stop() { for (const timer of this.timers) clearInterval(timer); this.timers = []; }
  restart() { this.start(); }
  private async syncPublicAccounts() {
    for (const account of this.db.listAccounts()) {
      try { await this.sync.syncAccount(account.id); } catch { /* account status captures the failure */ }
    }
  }
}
