import { afterEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '@/main/db/database';
import { cleanupTempDirs, hoursAgo, quote, seedHolding, tempDatabase, WATCH_ID } from './helpers';

afterEach(cleanupTempDirs);

describe('accounts and settings', () => {
  it('persists accounts, immutable ledger events and overlapping portfolios', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    db.addManualEvent({ accountId: account.id, type: 'market_purchase', marketHashName: 'AK-47 | Redline (Field-Tested)', quantity: 1, occurredAt: '2026-01-01T00:00:00.000Z', amountMinor: 5000, currency: 'EUR' });
    const holding = db.listHoldings()[0]!;
    db.savePortfolio({ id: crypto.randomUUID(), name: 'Rifles', description: '', color: '#fff', rules: [{ field: 'category', operator: 'equals', value: 'Weapon' }], manualAssetIds: [holding.id] });
    expect(db.dashboard()).toMatchObject({ costBasisMinor: 5000, holdingsCount: 1, coveragePercent: 100 });
    expect(db.listPortfolios()[0]).toMatchObject({ itemCount: 1, costBasisMinor: 5000 });
    expect(db.db.prepare('SELECT COUNT(*) count FROM ledger_events').get()).toMatchObject({ count: 1 });
    db.close();
  });

  it('is idempotent for the same SteamID and cascades on removal', () => {
    const db = tempDatabase();
    const first = db.addAccount({ steamId: WATCH_ID, displayName: 'A', kind: 'watch' });
    const again = db.addAccount({ steamId: WATCH_ID, displayName: 'B', kind: 'watch' });
    expect(again.id).toBe(first.id);
    expect(db.listAccounts()).toHaveLength(1);

    seedHolding(db, { name: 'AK-47 | Redline', accountId: first.id });
    expect(db.listHoldings()).toHaveLength(1);
    db.removeAccount(first.id);
    expect(db.listAccounts()).toHaveLength(0);
    expect(db.listHoldings()).toHaveLength(0);
    db.close();
  });

  it('merges missing settings over the defaults', () => {
    const db = tempDatabase();
    expect(db.getSettings()).toMatchObject({ language: 'de', currency: 'EUR', pricingBatchSize: 25, publicSyncMinutes: 15 });
    db.db.prepare("UPDATE settings SET value_json=? WHERE key='app'").run(JSON.stringify({ language: 'en' }));
    expect(db.getSettings()).toMatchObject({ language: 'en', currency: 'EUR', publicSyncMinutes: 15 });
    db.close();
  });

  it('migrates an existing version 1 database forward', () => {
    const db = tempDatabase();
    db.close();
    // Rebuild at v1 by dropping the v2-only index, then reopening must run the v2 step.
    const reopened = tempDatabase();
    reopened.db.exec('DROP INDEX IF EXISTS idx_valuation_time');
    reopened.db.pragma('user_version = 1');
    reopened.close();

    const migrated = tempDatabase();
    expect(migrated.db.pragma('user_version', { simple: true })).toBe(2);
    // Two storage units sharing a display name used to collide on UNIQUE(account_id, type, name).
    const account = migrated.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    migrated.ensureStorageLocation(account.id, 'steam-1', 'Chest');
    expect(() => migrated.ensureStorageLocation(account.id, 'steam-2', 'Chest')).not.toThrow();
    expect(migrated.db.prepare('SELECT COUNT(*) count FROM storage_locations WHERE name=?').get('Chest')).toMatchObject({ count: 2 });
    migrated.close();
  });
});

describe('cost basis invariant', () => {
  it('stores the total cost of the holding, not the unit cost', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    // A 120-case stack acquired for EUR 145.00 in total.
    db.addManualEvent({ accountId: account.id, type: 'market_purchase', marketHashName: 'Dreams & Nightmares Case', quantity: 120, occurredAt: '2026-01-01T00:00:00.000Z', amountMinor: 14500, currency: 'EUR' });
    const holding = db.listHoldings()[0]!;
    expect(holding.quantity).toBe(120);
    expect(holding.costBasisMinor).toBe(14500);

    // Value is per unit and must be multiplied before it meets the total basis.
    const catalogId = db.db.prepare('SELECT id FROM catalog_items WHERE market_hash_name=?').get('Dreams & Nightmares Case') as { id: string };
    quote(db, catalogId.id, 200, hoursAgo(0));
    const valued = db.listHoldings()[0]!;
    expect(valued.currentValueMinor).toBe(200);
    expect(db.dashboard().totalValueMinor).toBe(200 * 120);
    expect(db.dashboard().unrealizedPnlMinor).toBe(200 * 120 - 14500);
    db.close();
  });

  it('keeps the demo seed consistent with the invariant', () => {
    const db = tempDatabase();
    db.seedDemo();
    const holdings = db.listHoldings();
    expect(holdings.length).toBeGreaterThan(0);
    const dashboard = db.dashboard();
    // The demo stacks 120 cases. Its basis must be the total for the holding, which is far
    // larger than the single-unit price, not the per-unit figure the old seed wrote.
    const stacked = holdings.filter((item) => item.quantity > 1);
    expect(stacked.length).toBeGreaterThan(0);
    for (const holding of stacked) {
      expect(holding.costBasisMinor).toBeGreaterThan(holding.currentValueMinor);
    }
    expect(dashboard.costBasisMinor).toBeGreaterThan(0);
    expect(dashboard.totalValueMinor).toBeGreaterThan(0);
    db.close();
  });
});

describe('realized P&L', () => {
  it('subtracts the relieved cost basis instead of reporting gross revenue', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    db.addManualEvent({ accountId: account.id, type: 'market_purchase', marketHashName: 'AK-47 | Redline', quantity: 1, occurredAt: '2026-01-01T00:00:00.000Z', amountMinor: 5000, currency: 'EUR' });
    db.addManualEvent({ accountId: account.id, type: 'market_sale', marketHashName: 'AK-47 | Redline', quantity: 1, occurredAt: '2026-02-01T00:00:00.000Z', amountMinor: 8000, currency: 'EUR' });

    const dashboard = db.dashboard();
    expect(dashboard.realizedPnlMinor).toBe(3000);
    expect(dashboard.realizedUnpricedCount).toBe(0);
    db.close();
  });

  it('excludes sales recorded in another currency', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    db.addManualEvent({ accountId: account.id, type: 'market_purchase', marketHashName: 'AK-47 | Redline', quantity: 1, occurredAt: '2026-01-01T00:00:00.000Z', amountMinor: 5000, currency: 'EUR' });
    db.addManualEvent({ accountId: account.id, type: 'market_sale', marketHashName: 'AK-47 | Redline', quantity: 1, occurredAt: '2026-02-01T00:00:00.000Z', amountMinor: 9000, currency: 'USD' });
    // Summing USD into a EUR report was the original defect.
    expect(db.dashboard().realizedPnlMinor).toBe(0);
    db.close();
  });

  it('counts a sale as unpriced instead of inflating the profit when no basis is known', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    db.addManualEvent({ accountId: account.id, type: 'market_sale', marketHashName: 'Never Tracked Item', quantity: 1, occurredAt: '2026-02-01T00:00:00.000Z', amountMinor: 9000, currency: 'EUR' });
    const dashboard = db.dashboard();
    expect(dashboard.realizedPnlMinor).toBe(0);
    expect(dashboard.realizedUnpricedCount).toBe(1);
    db.close();
  });
});

describe('asset identity across syncs', () => {
  it('revives a departed asset instead of violating the unique constraint', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    const assetId = db.insertAsset(account.id, catalogId, { steamAssetId: 'steam-1', classId: '', instanceId: '', quantity: 1, acquisitionSource: 'inventory_sync' });

    // Two consecutive misses flip the row to 'departed', but the row itself stays behind.
    db.markMissing(assetId, 1, false);
    db.markMissing(assetId, 2, true);
    expect(db.db.prepare('SELECT status FROM asset_instances WHERE id=?').get(assetId)).toMatchObject({ status: 'departed' });
    // listRawAssets hides departed rows, so reconciliation sees the returning item as "added".
    expect(db.listRawAssets(account.id)).toHaveLength(0);

    // The regression: this used to throw UNIQUE(account_id, steam_asset_id) and roll the whole
    // sync transaction back, leaving the account permanently unable to sync.
    expect(() => db.insertAsset(account.id, catalogId, { steamAssetId: 'steam-1', classId: '', instanceId: '', quantity: 1, acquisitionSource: 'inventory_sync' })).not.toThrow();
    expect(db.listRawAssets(account.id)).toHaveLength(1);
    expect(db.db.prepare('SELECT status,missing_count FROM asset_instances WHERE id=?').get(assetId)).toMatchObject({ status: 'active', missing_count: 0 });
    db.close();
  });

  it('keeps first_seen_at and acquired_at when an asset is revived', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    const id = db.insertAsset(account.id, catalogId, { steamAssetId: 'steam-1', classId: '', instanceId: '', quantity: 1, acquiredAt: '2026-01-01T00:00:00.000Z' });
    const before = db.db.prepare('SELECT first_seen_at,acquired_at FROM asset_instances WHERE id=?').get(id) as Record<string, string>;
    db.insertAsset(account.id, catalogId, { steamAssetId: 'steam-1', classId: '', instanceId: '', quantity: 1, acquiredAt: '2026-06-01T00:00:00.000Z' });
    const after = db.db.prepare('SELECT first_seen_at,acquired_at FROM asset_instances WHERE id=?').get(id) as Record<string, string>;
    expect(after).toEqual(before);
    db.close();
  });
});

describe('catalog merging', () => {
  it('does not let a Game Coordinator sync wipe metadata the public connector stored', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const location = db.ensureDefaultLocation(account.id);
    db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline (Field-Tested)', category: 'Weapon', collection: 'The Phoenix Collection', rarity: 'Classified', iconUrl: 'https://example.test/icon.png', metadata: { source: 'public' } });
    db.upsertGcAsset(account.id, location, { id: 'gc-1', market_hash_name: 'AK-47 | Redline', def_index: 7 });

    const row = db.db.prepare('SELECT * FROM catalog_items WHERE market_hash_name=?').get('AK-47 | Redline') as Record<string, unknown>;
    expect(row.collection_name).toBe('The Phoenix Collection');
    expect(row.rarity).toBe('Classified');
    expect(row.icon_url).toBe('https://example.test/icon.png');
    expect(JSON.parse(String(row.metadata_json))).toEqual({ defIndex: 7 });
    db.close();
  });
});

describe('reconciliation issues', () => {
  it('dedupes an open issue even when no asset is attached', () => {
    const db = tempDatabase();
    const issue = { accountId: undefined, kind: 'account_sync_failure', title: 'Sync failed', detail: 'Steam returned 500', confidence: 0.2 };
    db.addIssue(issue); db.addIssue(issue); db.addIssue(issue);
    // 'asset_id = NULL' never matches in SQL, so this used to insert a new row every sync.
    expect(db.listIssues()).toHaveLength(1);
    db.close();
  });

  it('keeps distinct kinds apart and respects resolution', () => {
    const db = tempDatabase();
    db.addIssue({ accountId: undefined, kind: 'a', title: 'A', detail: '', confidence: 0.1 });
    db.addIssue({ accountId: undefined, kind: 'b', title: 'B', detail: '', confidence: 0.1 });
    expect(db.listIssues()).toHaveLength(2);

    // Resolving one kind must not affect the other, and a resolved kind may be raised again.
    const kindA = db.listIssues().find((issue) => issue.kind === 'a')!;
    db.resolveIssue(kindA.id, 'ignored');
    expect(db.listIssues().filter((issue) => issue.status === 'open').map((issue) => issue.kind)).toEqual(['b']);

    // 'a' is still deduped while resolved? No — the dedupe only guards open rows, so this
    // creates a fresh open issue rather than silently re-resolving the old one.
    db.addIssue({ accountId: undefined, kind: 'a', title: 'A again', detail: '', confidence: 0.1 });
    expect(db.listIssues().filter((issue) => issue.status === 'open').map((issue) => issue.kind).sort()).toEqual(['a', 'b']);

    // A second open row of the same kind is still suppressed.
    db.addIssue({ accountId: undefined, kind: 'a', title: 'A third', detail: '', confidence: 0.1 });
    expect(db.listIssues().filter((issue) => issue.status === 'open' && issue.kind === 'a')).toHaveLength(1);
    db.close();
  });
});

describe('price selection', () => {
  it('follows providerPriority instead of whichever provider wrote last', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    seedHolding(db, { name: 'AK-47 | Redline', accountId: account.id, steamAssetId: 'steam-1' });
    quote(db, catalogId, 1000, hoursAgo(2), 'steam');
    quote(db, catalogId, 9999, hoursAgo(0), 'csfloat');

    db.setSettings({ ...db.getSettings(), providerPriority: ['steam', 'csfloat', 'priceempire'] });
    expect(db.listHoldings()[0]).toMatchObject({ currentValueMinor: 1000, priceProvider: 'steam' });
    expect(db.listAccounts()[0]!.valueMinor).toBe(1000);

    db.setSettings({ ...db.getSettings(), providerPriority: ['csfloat', 'steam', 'priceempire'] });
    expect(db.listHoldings()[0]).toMatchObject({ currentValueMinor: 9999, priceProvider: 'csfloat' });
    expect(db.listAccounts()[0]!.valueMinor).toBe(9999);
    db.close();
  });

  it('falls back to the next provider when the preferred one has no quote', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    seedHolding(db, { name: 'AK-47 | Redline', accountId: account.id, steamAssetId: 'steam-1' });
    quote(db, catalogId, 4200, hoursAgo(0), 'csfloat');
    expect(db.listHoldings()[0]).toMatchObject({ currentValueMinor: 4200, priceProvider: 'csfloat' });
    db.close();
  });

  it('reports a 24h mover from the stored history', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    seedHolding(db, { name: 'AK-47 | Redline', accountId: account.id, steamAssetId: 'steam-1' });
    quote(db, catalogId, 1000, hoursAgo(30));
    quote(db, catalogId, 1500, hoursAgo(1));

    const movers = db.listMovers(24);
    expect(movers[0]).toMatchObject({ name: 'AK-47 | Redline', valueMinor: 1500 });
    expect(movers[0]!.changePercent).toBeCloseTo(50, 5);
    db.close();
  });

  it('ignores an item that only has a current quote when computing a 24h mover', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const catalogId = db.upsertCatalog({ marketHashName: 'Brand New', displayName: 'Brand New', category: 'Weapon' });
    seedHolding(db, { name: 'Brand New', accountId: account.id, steamAssetId: 'steam-2' });
    quote(db, catalogId, 500, hoursAgo(0));
    // A brand new item must not read as an infinite or 100% gain.
    expect(db.listMovers(24)).toHaveLength(0);
    db.close();
  });
});

describe('valuation snapshots and change', () => {
  it('computes 24h change from the snapshot series and reports none without history', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const catalogId = db.upsertCatalog({ marketHashName: 'AK-47 | Redline', displayName: 'AK-47 | Redline', category: 'Weapon' });
    seedHolding(db, { name: 'AK-47 | Redline', accountId: account.id, steamAssetId: 'steam-1' });
    // Distinct timestamps: price_quotes is UNIQUE on (item, provider, observed_at), so two
    // quotes stamped in the same millisecond would silently collapse into one.
    quote(db, catalogId, 1000, hoursAgo(25));
    db.db.prepare('INSERT INTO valuation_snapshots(id,observed_at,value_minor,deposits_minor,pnl_minor,currency) VALUES(?,?,?,?,?,?)')
      .run(crypto.randomUUID(), hoursAgo(26), 1000, 0, 0, 'EUR');
    quote(db, catalogId, 1200, hoursAgo(0));
    expect(db.dashboard().change24hPercent).toBeCloseTo(20, 5);
    // No snapshot that old means "no history yet", not a fabricated 0% that looks measured.
    expect(db.valueAtOrBefore('EUR', hoursAgo(24 * 30))).toBeUndefined();
    expect(db.dashboard().change7dPercent).toBe(0);
    db.close();
  });
});

describe('pricing worklist', () => {
  it('prices unquoted items before quoted ones, most valuable first', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const cheap = db.upsertCatalog({ marketHashName: 'Cheap Item', displayName: 'Cheap Item', category: 'Weapon' });
    const rich = db.upsertCatalog({ marketHashName: 'Rich Item', displayName: 'Rich Item', category: 'Weapon' });
    const mid = db.upsertCatalog({ marketHashName: 'Mid Item', displayName: 'Mid Item', category: 'Weapon' });
    seedHolding(db, { name: 'Cheap Item', accountId: account.id, steamAssetId: 'a' });
    seedHolding(db, { name: 'Rich Item', accountId: account.id, steamAssetId: 'b' });
    seedHolding(db, { name: 'Mid Item', accountId: account.id, steamAssetId: 'c' });
    // One shared timestamp: quotes are ranked by staleness, so two quotes written in different
    // milliseconds would order arbitrarily and make the assertion time-dependent.
    const past = hoursAgo(1);
    quote(db, cheap, 100, past);
    quote(db, mid, 5_000, past);

    // The expensive knife is still unquoted and must be priced before the already-known cheap
    // item. The old query sorted alphabetically, so it never would have been. Among equally
    // fresh quotes the more valuable holding comes first.
    expect(db.listCatalogForPricing(10).map((item) => item.marketHashName)).toEqual(['Rich Item', 'Mid Item', 'Cheap Item']);
    db.close();
  });

  it('never leaves an item unpriced, however deep it sorts', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    for (let index = 0; index < 12; index += 1) {
      const name = `Item ${String(index).padStart(3, '0')}`;
      seedHolding(db, { name, accountId: account.id, steamAssetId: `a${index}` });
    }
    // Two cycles of six must cover all twelve; the old 50-cap scheme would be the same here,
    // but the point is that a bounded batch still reaches the tail.
    const seen = new Set<string>();
    for (let cycle = 0; cycle < 2; cycle += 1) {
      for (const item of db.listCatalogForPricing(6)) {
        const catalogId = db.db.prepare('SELECT id FROM catalog_items WHERE market_hash_name=?').get(item.marketHashName) as { id: string };
        quote(db, catalogId.id, 100 + cycle, hoursAgo(0));
        seen.add(item.marketHashName);
      }
    }
    expect(seen.size).toBe(12);
    db.close();
  });

  it('re-picks the stalest quote before a fresh one', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const stale = db.upsertCatalog({ marketHashName: 'Stale Item', displayName: 'Stale Item', category: 'Weapon' });
    const fresh = db.upsertCatalog({ marketHashName: 'Fresh Item', displayName: 'Fresh Item', category: 'Weapon' });
    const never = db.upsertCatalog({ marketHashName: 'Never Quoted', displayName: 'Never Quoted', category: 'Weapon' });
    seedHolding(db, { name: 'Stale Item', accountId: account.id, steamAssetId: 'a' });
    seedHolding(db, { name: 'Fresh Item', accountId: account.id, steamAssetId: 'b' });
    seedHolding(db, { name: 'Never Quoted', accountId: account.id, steamAssetId: 'c' });
    quote(db, stale, 100, hoursAgo(50));
    quote(db, fresh, 100, hoursAgo(0));

    expect(db.listCatalogForPricing(10).map((item) => item.marketHashName)).toEqual(['Never Quoted', 'Stale Item', 'Fresh Item']);
    db.close();
  });

  it('counts items that still have no quote in the reporting currency', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    seedHolding(db, { name: 'A Item', accountId: account.id, steamAssetId: 'a' });
    seedHolding(db, { name: 'B Item', accountId: account.id, steamAssetId: 'b' });
    expect(db.countCatalogNeedingPrice('EUR')).toBe(2);
    db.close();
  });
});

describe('ledger idempotency', () => {
  it('does not duplicate an event when the same source key is replayed', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    const input = { accountId: account.id, type: 'market_purchase' as const, marketHashName: 'AK-47 | Redline', quantity: 1, occurredAt: '2026-01-01T00:00:00.000Z', amountMinor: 5000, currency: 'EUR' };
    db.addManualEvent(input, 'import:row-1');
    db.addManualEvent(input, 'import:row-1');
    // The random source_key this used to generate made every re-import a full duplicate.
    expect(db.db.prepare('SELECT COUNT(*) count FROM ledger_events').get()).toMatchObject({ count: 1 });
    expect(db.db.prepare('SELECT COUNT(*) count FROM transaction_lines').get()).toMatchObject({ count: 1 });
    db.close();
  });
});

describe('tradeable flag', () => {
  it('surfaces Steam tradability from the stored provider payload', () => {
    const db = tempDatabase();
    const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
    seedHolding(db, { name: 'Sellable', accountId: account.id, steamAssetId: 'a', tradable: true });
    seedHolding(db, { name: 'Locked', accountId: account.id, steamAssetId: 'b', tradable: false });
    seedHolding(db, { name: 'Unknown', accountId: account.id, steamAssetId: 'c' });
    const byName = Object.fromEntries(db.listHoldings().map((item) => [item.displayName, item.tradable]));
    expect(byName).toEqual({ Sellable: true, Locked: false, Unknown: undefined });
    db.close();
  });
});

describe('instance type', () => {
  it('is a real better-sqlite3 handle in WAL mode', () => {
    const db = tempDatabase();
    expect(db.db).toBeInstanceOf(Object);
    expect(String(db.db.pragma('journal_mode', { simple: true })).toLowerCase()).toBe('wal');
    expect(db.db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.db.pragma('user_version', { simple: true })).toBe(2);
    db.close();
  });
});

describe('type contract', () => {
  it('AppDatabase exposes the methods the services rely on', () => {
    const db: AppDatabase = tempDatabase();
    for (const method of ['close', 'getSettings', 'setSettings', 'listAccounts', 'addAccount', 'removeAccount', 'getAccount', 'setAccountSyncState',
      'ensureDefaultLocation', 'ensureStorageLocation', 'findLocationId', 'upsertGcAsset', 'listRawAssets', 'upsertCatalog', 'insertAsset', 'updateAsset',
      'markMissing', 'addIssue', 'listIssues', 'resolveIssue', 'listHoldings', 'addManualEvent', 'insertPriceQuote', 'listCatalogForPricing',
      'countCatalogNeedingPrice', 'valueAtOrBefore', 'listMovers', 'listPortfolios', 'savePortfolio', 'deletePortfolio', 'listTradePlans', 'saveTradePlan',
      'deleteTradePlan', 'dashboard', 'createSnapshot', 'seedDemo']) {
      expect(typeof (db as unknown as Record<string, unknown>)[method], method).toBe('function');
    }
    db.close();
  });
});
