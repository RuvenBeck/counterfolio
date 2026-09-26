import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scheduler } from '@/main/services/scheduler';
import type { AppDatabase } from '@/main/db/database';
import type { SyncService } from '@/main/services/syncService';

const settings = (overrides = {}) => ({
  language: 'de' as const, currency: 'EUR', startWithWindows: false,
  publicSyncMinutes: 15, privateSyncMinutes: 60, priceSyncMinutes: 30, storageSyncHours: 24,
  providerPriority: ['steam'], privateConnectorAcknowledged: false, pricingBatchSize: 25, ...overrides
});

function harness(options: { accounts?: Array<{ id: string; privateConnectorEnabled: boolean }>; settings?: ReturnType<typeof settings> } = {}) {
  const db = { getSettings: () => options.settings ?? settings(), listAccounts: () => options.accounts ?? [] } as unknown as AppDatabase;
  const sync = {
    syncAccount: vi.fn(async () => ({ accountId: 'a', added: 0, updated: 0, missing: 0, total: 0, completedAt: '', warnings: [] })),
    syncPrices: vi.fn(async () => ({ requested: 0, priced: 0, warnings: [] })),
    syncPrivateHistory: vi.fn(async () => ({ imported: 0, skipped: 0 })),
    syncPrivateAndStorage: vi.fn(async () => [])
  } as unknown as SyncService;
  return { db, sync, scheduler: new Scheduler(db, sync) };
}

afterEach(() => { vi.useRealTimers(); });

describe('Scheduler registration', () => {
  it('registers a timer for every configurable interval', () => {
    vi.useFakeTimers();
    const { scheduler } = harness();
    scheduler.start();
    // Four intervals: public inventory, prices, private history, storage units. Previously only
    // the first two existed, so privateSyncMinutes and storageSyncHours changed nothing.
    expect(vi.getTimerCount()).toBe(4);
    scheduler.stop();
  });

  it('fires each job on its own configured cadence', () => {
    vi.useFakeTimers();
    const accounts = [{ id: 'a1', privateConnectorEnabled: false }];
    const { scheduler, sync } = harness({ accounts, settings: settings({ publicSyncMinutes: 5, privateSyncMinutes: 120, priceSyncMinutes: 45, storageSyncHours: 6 }) });
    scheduler.start();

    // After 5 minutes only the public inventory job is due.
    vi.advanceTimersByTime(5 * 60_000);
    expect(sync.syncAccount).toHaveBeenCalledTimes(1);
    expect(sync.syncPrices).not.toHaveBeenCalled();
    expect(sync.syncPrivateHistory).not.toHaveBeenCalled();

    // At 45 min: inventory has run 9 times, prices once (t=45), private history still waits for 120.
    vi.advanceTimersByTime(40 * 60_000);
    expect(sync.syncAccount).toHaveBeenCalledTimes(9);
    expect(sync.syncPrices).toHaveBeenCalledTimes(1);
    expect(sync.syncPrivateHistory).not.toHaveBeenCalled();

    // At 120 min: prices twice, private history once, storage units still wait for 6 h.
    vi.advanceTimersByTime(75 * 60_000);
    expect(sync.syncPrices).toHaveBeenCalledTimes(2);
    expect(sync.syncPrivateHistory).toHaveBeenCalledTimes(1);
    expect(sync.syncPrivateAndStorage).not.toHaveBeenCalled();

    // At 6 h the storage job is finally due.
    vi.advanceTimersByTime(4 * 3_600_000);
    expect(sync.syncPrivateAndStorage).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it('stop() clears every interval', () => {
    vi.useFakeTimers();
    const { scheduler } = harness();
    scheduler.start();
    expect(vi.getTimerCount()).toBe(4);
    scheduler.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('restart() does not leave a second set of intervals behind', () => {
    vi.useFakeTimers();
    const { scheduler } = harness();
    scheduler.start();
    scheduler.restart();
    expect(vi.getTimerCount()).toBe(4);
    scheduler.stop();
  });
});

describe('Scheduler shutdown', () => {
  it('does not fire the launch pass after stop()', async () => {
    // The regression: runOnce used a bare setTimeout that stop() could not reach, so quitting
    // inside the first two seconds left it firing against a closed database and produced
    // "The database connection is not open" as an unhandled rejection on every quick launch.
    vi.useFakeTimers();
    const { scheduler, sync } = harness();
    scheduler.runOnce();
    expect(vi.getTimerCount()).toBe(1);
    scheduler.stop();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sync.syncAccount).not.toHaveBeenCalled();
    expect(sync.syncPrices).not.toHaveBeenCalled();
  });

  it('runs the launch pass when it is not cancelled', async () => {
    vi.useFakeTimers();
    const { scheduler, sync } = harness({ accounts: [{ id: 'a1', privateConnectorEnabled: false }] });
    scheduler.runOnce();
    await vi.advanceTimersByTimeAsync(2_100);
    expect(sync.syncAccount).toHaveBeenCalledTimes(1);
    expect(sync.syncPrices).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });
});

describe('Scheduler resilience', () => {
  it('keeps going when one account fails to sync', async () => {
    vi.useFakeTimers();
    const { scheduler, sync } = harness({ accounts: [{ id: 'a1', privateConnectorEnabled: false }, { id: 'a2', privateConnectorEnabled: false }] });
    (sync.syncAccount as ReturnType<typeof vi.fn>).mockImplementation(async (id: string) => {
      if (id === 'a1') throw new Error('Steam 503');
      return { accountId: id, added: 0, updated: 0, missing: 0, total: 0, completedAt: '', warnings: [] };
    });
    scheduler.runOnce();
    await vi.advanceTimersByTimeAsync(2_100);
    // A rate limit on one account must not stop the rest from syncing.
    expect(sync.syncAccount).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it('a rejected price sync does not escape as an unhandled rejection', async () => {
    const { scheduler, sync } = harness();
    (sync.syncPrices as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('price provider down'));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    // Real timers here: the check is about the rejection escaping, not about the schedule, and
    // faking timers would also fake the macrotask the rejection lands in.
    scheduler.runOnce();
    await new Promise((resolve) => setTimeout(resolve, 2_400));
    process.off('unhandledRejection', onUnhandled);
    expect(sync.syncPrices).toHaveBeenCalled();
    expect(unhandled).toEqual([]);
    scheduler.stop();
  });
});
