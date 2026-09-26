import { afterEach, describe, expect, it, vi } from 'vitest';
import { SyncService } from '@/main/services/syncService';
import type { PriceProvider } from '@/core/pricing';
import type { SteamAccount } from '@/shared/types';
import type { ConnectorAsset } from '@/main/connectors/publicInventory';
import { cleanupTempDirs, hoursAgo, tempDatabase, WATCH_ID } from './helpers';
import type { AppDatabase } from '@/main/db/database';

afterEach(cleanupTempDirs);

const asset = (steamAssetId: string, overrides: Partial<ConnectorAsset> = {}): ConnectorAsset => ({
  steamAssetId, classId: 'c', instanceId: '0', marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline',
  quantity: 1, category: 'Weapon', tradable: true, locationKey: 'Steam Inventory', payload: { tradable: 1 }, ...overrides
});

interface Harness {
  db: AppDatabase;
  sync: SyncService;
  account: SteamAccount;
  publicInventory: { fetch: (steamId: string) => Promise<{ assets: ConnectorAsset[]; warnings: string[] }> };
  privateSteam: { hasSession: () => boolean; sessionCookie: () => string | undefined; fetchMarketHistory: () => Promise<unknown>; fetchInventoryHistory: () => Promise<unknown> };
  gameCoordinator: { fetchStorageUnits: () => Promise<never[]> };
  prices: Map<string, PriceProvider>;
}

function harness(db: AppDatabase, initial: ConnectorAsset[] = []): Harness {
  let snapshot = initial;
  const publicInventory = { fetch: vi.fn(async () => ({ assets: snapshot, warnings: [] as string[] })) };
  const privateSteam = {
    hasSession: vi.fn(() => false),
    sessionCookie: vi.fn(() => 'steamLoginSecure=test; sessionid=test'),
    fetchMarketHistory: vi.fn(async () => ({ events: [], skipped: 0, truncated: false })),
    fetchInventoryHistory: vi.fn(async () => ({ events: [], skipped: 0 }))
  };
  const gameCoordinator = { fetchStorageUnits: vi.fn(async () => []) };
  const prices = new Map<string, PriceProvider>();
  const sync = new SyncService(db, publicInventory as never, privateSteam as never, gameCoordinator as never, prices);
  const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' })!;
  return { db, sync, account, publicInventory, privateSteam, gameCoordinator, prices, };
}

/** A price provider that answers every requested item with the same price. */
const provider = (price: number, id = 'steam'): PriceProvider => ({
  id,
  capabilities: { current: true, historical: false, instancePricing: false },
  getCurrentQuotes: vi.fn(async (request) => request.marketHashNames.map((marketHashName: string) => ({
    marketHashName, provider: id, priceMinor: price, currency: request.currency,
    originalPriceMinor: price, originalCurrency: 'EUR', fxRate: 1, observedAt: new Date().toISOString(), quality: 'live' as const
  }))),
  getHistoricalQuotes: vi.fn(async () => [])
});

describe('syncAccount counters', () => {
  it('counts a first sync as all additions', async () => {
    const { sync, account } = harness(tempDatabase(), [asset('a'), asset('b')]);
    const result = await sync.syncAccount(account.id);
    expect(result).toMatchObject({ added: 2, updated: 0, missing: 0, total: 2 });
  });

  it('reports zero updates when nothing changed', async () => {
    const db = tempDatabase(); const h = harness(db, [asset('a')]);
    await h.sync.syncAccount(h.account.id);
    const second = await h.sync.syncAccount(h.account.id);
    // `updated` used to contain every asset seen in both sets, so this was always the full size.
    expect(second).toMatchObject({ added: 0, updated: 0, missing: 0, total: 1 });
  });

  it('counts a quantity change as a single update', async () => {
    const db = tempDatabase(); const h = harness(db, [asset('a')]);
    await h.sync.syncAccount(h.account.id);
    h.publicInventory.fetch = vi.fn(async () => ({ assets: [asset('a', { quantity: 9 })], warnings: [] }));
    expect(await h.sync.syncAccount(h.account.id)).toMatchObject({ added: 0, updated: 1, missing: 0 });
  });

  it('takes two syncs to confirm a departure and files a review issue', async () => {
    const db = tempDatabase(); const h = harness(db, [asset('a')]);
    await h.sync.syncAccount(h.account.id);
    h.publicInventory.fetch = vi.fn(async () => ({ assets: [], warnings: [] }));

    const first = await h.sync.syncAccount(h.account.id);
    expect(first).toMatchObject({ missing: 1 });
    expect(db.listIssues().map((issue) => issue.kind)).toEqual(['missing_asset']);

    const second = await h.sync.syncAccount(h.account.id);
    expect(second.missing).toBe(1);
    // Both remain in the review queue: the first miss and the confirmed departure are
    // separate facts, and the user is the one who resolves them.
    expect(db.listIssues().map((issue) => issue.kind).sort()).toEqual(['missing_asset', 'unmatched_departure']);
    expect(db.listHoldings()).toHaveLength(0);
  });

  it('survives an item that leaves and comes back', async () => {
    const db = tempDatabase(); const h = harness(db, [asset('a')]);
    await h.sync.syncAccount(h.account.id);
    h.publicInventory.fetch = vi.fn(async () => ({ assets: [], warnings: [] }));
    await h.sync.syncAccount(h.account.id);
    await h.sync.syncAccount(h.account.id);

    h.publicInventory.fetch = vi.fn(async () => ({ assets: [asset('a')], warnings: [] }));
    // The returning item was reconciled as "added" against a row that still existed, which used
    // to violate the unique constraint and wedge every later sync for this account.
    await expect(h.sync.syncAccount(h.account.id)).resolves.toMatchObject({ added: 1 });
    expect(db.listHoldings()).toHaveLength(1);
    await expect(h.sync.syncAccount(h.account.id)).resolves.toBeTruthy();
  });

  it('records the snapshot once per distinct payload', async () => {
    const db = tempDatabase(); const h = harness(db, [asset('a')]);
    await h.sync.syncAccount(h.account.id);
    await h.sync.syncAccount(h.account.id);
    expect(db.db.prepare('SELECT COUNT(*) count FROM inventory_snapshots').get()).toMatchObject({ count: 1 });
  });

  it('refuses a concurrent sync of the same account', async () => {
    const db = tempDatabase(); const h = harness(db, [asset('a')]);
    const first = h.sync.syncAccount(h.account.id);
    await expect(h.sync.syncAccount(h.account.id)).rejects.toThrow(/already syncing/);
    await first;
  });

  it('marks the account as failed and rethrows on a connector error', async () => {
    const db = tempDatabase(); const h = harness(db);
    h.publicInventory.fetch = vi.fn(async () => { throw new Error('Steam inventory is private or unavailable'); });
    await expect(h.sync.syncAccount(h.account.id)).rejects.toThrow(/private/);
    expect(db.getAccount(h.account.id)!.status).toBe('error');
  });

  it('rejects an unknown account', async () => {
    const { sync } = harness(tempDatabase());
    await expect(sync.syncAccount(crypto.randomUUID())).rejects.toThrow(/not found/);
  });
});

describe('syncAccount private and storage fan-out', () => {
  it('skips private connectors without a session', async () => {
    const h = harness(tempDatabase(), [asset('a')]);
    await h.sync.syncAccount(h.account.id);
    expect(h.privateSteam.fetchMarketHistory).not.toHaveBeenCalled();
  });

  it('runs private history and storage when a session exists', async () => {
    const db = tempDatabase();
    db.addAccount({ steamId: '76561198000000002', displayName: 'Own', kind: 'own', privateConnectorEnabled: true });
    const h = harness(db, [asset('a')]);
    const own = db.listAccounts().find((item) => item.kind === 'own')!;
    h.privateSteam.hasSession = vi.fn(() => true);
    await h.sync.syncAccount(own.id);
    expect(h.privateSteam.fetchMarketHistory).toHaveBeenCalledTimes(1);
    expect(h.gameCoordinator.fetchStorageUnits).toHaveBeenCalledTimes(1);
  });

  it('collects a connector failure as a warning instead of failing the sync', async () => {
    const db = tempDatabase();
    db.addAccount({ steamId: '76561198000000002', displayName: 'Own', kind: 'own', privateConnectorEnabled: true });
    const h = harness(db, [asset('a')]);
    const own = db.listAccounts().find((item) => item.kind === 'own')!;
    h.privateSteam.hasSession = vi.fn(() => true);
    h.privateSteam.fetchMarketHistory = vi.fn(async () => { throw new Error('session expired'); });

    const result = await h.sync.syncAccount(own.id);
    expect(result.warnings).toContain('session expired');
    expect(db.getAccount(own.id)!.status).toBe('warning');
    // The inventory part still landed.
    expect(result.added).toBe(1);
  });
});

describe('syncPrices', () => {
  it('prices every unquoted item, not only the first fifty', async () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' })!;
    for (let index = 0; index < 70; index += 1) {
      const catalogId = db.upsertCatalog({ marketHashName: `Item ${String(index).padStart(3, '0')}`, displayName: `Item ${index}`, category: 'Weapon' });
      db.insertAsset(account.id, catalogId, { steamAssetId: `a${index}`, classId: '', instanceId: '', quantity: 1 });
    }
    const steam = provider(500);
    const h = harness(db); h.prices.set('steam', steam);

    const cycles = Math.ceil(70 / 25);
    for (let cycle = 0; cycle < cycles; cycle += 1) await h.sync.syncPrices();
    // The old worklist was LIMIT 50, so items beyond that were valued at cost basis forever.
    expect(db.countCatalogNeedingPrice('EUR')).toBe(0);
    expect(db.listHoldings().every((item) => item.currentValueMinor === 500)).toBe(true);
  });

  it('reports a provider failure without aborting the cycle', async () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' })!;
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    db.insertAsset(account.id, catalogId, { steamAssetId: 'a', classId: '', instanceId: '', quantity: 1 });

    const h = harness(db);
    h.prices.set('steam', { ...provider(1), getCurrentQuotes: vi.fn(async () => { throw new Error('Steam 503'); }) } as PriceProvider);
    const result = await h.sync.syncPrices();
    expect(result.warnings.join(' ')).toContain('Steam 503');
  });

  it('keeps going when the first provider fails and a later one answers', async () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' })!;
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    db.insertAsset(account.id, catalogId, { steamAssetId: 'a', classId: '', instanceId: '', quantity: 1 });

    const h = harness(db);
    h.prices.set('steam', { ...provider(1), getCurrentQuotes: vi.fn(async () => { throw new Error('Steam 503'); }) } as PriceProvider);
    h.prices.set('csfloat', provider(777, 'csfloat'));

    await h.sync.syncPrices();
    expect(db.listHoldings()[0]).toMatchObject({ currentValueMinor: 777, priceProvider: 'csfloat' });
  });

  it('writes a valuation snapshot so the change series has a baseline', async () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' })!;
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    db.insertAsset(account.id, catalogId, { steamAssetId: 'a', classId: '', instanceId: '', quantity: 1 });
    const h = harness(db); h.prices.set('steam', provider(1000));

    await h.sync.syncPrices();
    const snapshots = db.db.prepare('SELECT COUNT(*) count FROM valuation_snapshots').get() as { count: number };
    expect(snapshots.count).toBe(1);
  });

  it('skips a provider that is not registered', async () => {
    const db = tempDatabase();
    db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const h = harness(db);
    await expect(h.sync.syncPrices()).resolves.toMatchObject({ priced: 0 });
  });
});

describe('syncPrivateAndStorage', () => {
  it('does nothing when no account has a private session', async () => {
    const db = tempDatabase();
    db.addAccount({ steamId: WATCH_ID, displayName: 'Watch', kind: 'watch' });
    const h = harness(db);
    expect(await h.sync.syncPrivateAndStorage()).toEqual([]);
    expect(h.privateSteam.fetchMarketHistory).not.toHaveBeenCalled();
  });

  it('walks every connected own account', async () => {
    const db = tempDatabase();
    db.addAccount({ steamId: '76561198000000002', displayName: 'Own A', kind: 'own', privateConnectorEnabled: true });
    db.addAccount({ steamId: '76561198000000003', displayName: 'Own B', kind: 'own', privateConnectorEnabled: true });
    const h = harness(db);
    h.privateSteam.hasSession = vi.fn(() => true);
    const results = await h.sync.syncPrivateAndStorage();
    expect(results).toHaveLength(2);
    expect(h.gameCoordinator.fetchStorageUnits).toHaveBeenCalledTimes(2);
  });
});

describe('price history used by the dashboard', () => {
  it('feeds a real 24h change once two cycles have run', async () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' })!;
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    db.insertAsset(account.id, catalogId, { steamAssetId: 'a', classId: '', instanceId: '', quantity: 1 });

    const h = harness(db);
    h.prices.set('steam', provider(1000));
    await h.sync.syncPrices();
    // Backdate the stored baseline so the second cycle has something to compare against.
    db.db.prepare('UPDATE valuation_snapshots SET observed_at=?').run(hoursAgo(26));
    db.db.prepare('UPDATE price_quotes SET observed_at=?').run(hoursAgo(26));

    h.prices.set('steam', provider(1500));
    await h.sync.syncPrices();
    expect(db.dashboard().change24hPercent).toBeCloseTo(50, 5);
  });
});
