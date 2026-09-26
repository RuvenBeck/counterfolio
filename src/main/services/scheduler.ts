import type { AppDatabase } from '@/main/db/database';
import type { SyncService } from '@/main/services/syncService';

/**
 * Owns every recurring job.
 *
 * It previously registered only two timers — public inventory sync and price sync — while
 * `privateSyncMinutes` and `storageSyncHours` were validated, persisted and offered in the UI
 * but never read by anything. Private history and storage therefore only ever ran as a side
 * effect of an inventory sync, and `storageSyncHours` did nothing at all.
 */
export class Scheduler {
  private timers: NodeJS.Timeout[] = [];
  constructor(private readonly db: AppDatabase, private readonly sync: SyncService) {}

  start() {
    this.stop();
    const settings = this.db.getSettings();
    this.timers.push(setInterval(() => void this.syncPublicAccounts(), settings.publicSyncMinutes * 60_000));
    this.timers.push(setInterval(() => void this.sync.syncPrices().catch(() => undefined), settings.priceSyncMinutes * 60_000));
    this.timers.push(setInterval(() => void this.syncPrivateHistory(), settings.privateSyncMinutes * 60_000));
    // Storage units get their own long interval: the job blocks while CS2 is running and needs
    // a live Game Coordinator session, so it must not ride along with the inventory cadence.
    this.timers.push(setInterval(() => void this.sync.syncPrivateAndStorage(), settings.storageSyncHours * 3_600_000));
  }

  stop() { for (const timer of this.timers) clearTimeout(timer); this.timers = []; }
  restart() { this.start(); }

  /**
   * One pass shortly after launch. Without it a fresh install showed no prices at all until the
   * first priceSyncMinutes interval elapsed, which read as a broken app.
   */
  runOnce() {
    // Registered with the rest so `stop()` can cancel it. It used to be a bare setTimeout, so
    // quitting inside the first two seconds left it firing against a closed database and threw
    // "The database connection is not open" as an unhandled rejection on every quick launch.
    const timer = setTimeout(() => {
      this.timers = this.timers.filter((entry) => entry !== timer);
      void this.syncPublicAccounts();
      void this.sync.syncPrices().catch(() => undefined);
    }, 2_000);
    this.timers.push(timer);
  }

  private async syncPublicAccounts() {
    for (const account of this.db.listAccounts()) {
      try { await this.sync.syncAccount(account.id); } catch { /* account status captures the failure */ }
    }
  }

  private async syncPrivateHistory() {
    for (const account of this.db.listAccounts()) {
      try { await this.sync.syncPrivateHistory(account.id); } catch { /* surfaced on the next account sync */ }
    }
  }
}
