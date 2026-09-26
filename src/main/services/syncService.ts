import { randomUUID } from 'node:crypto';
import { reconcileSnapshot, deterministicImportKey } from '@/core/reconciliation';
import type { AppDatabase } from '@/main/db/database';
import { PublicInventoryConnector } from '@/main/connectors/publicInventory';
import type { PrivateSteamConnector } from '@/main/connectors/privateSteam';
import type { PriceProvider } from '@/core/pricing';
import type { SyncResult } from '@/shared/types';
import type { GameCoordinatorConnector } from '@/main/connectors/gameCoordinator';
import { SteamItemImageResolver } from '@/main/connectors/steamItemImage';

export class SyncService {
  private running = new Set<string>();
  constructor(private readonly db: AppDatabase, private readonly publicInventory: PublicInventoryConnector,
    private readonly privateSteam: PrivateSteamConnector, private readonly gameCoordinator: GameCoordinatorConnector,
    private readonly priceProviders: Map<string, PriceProvider>) {}

  async syncAccount(accountId: string): Promise<SyncResult> {
    if (this.running.has(accountId)) throw new Error('This account is already syncing');
    const account = this.db.getAccount(accountId); if (!account) throw new Error('Account not found');
    this.running.add(accountId); this.db.setAccountSyncState(accountId, 'syncing'); const warnings: string[] = [];
    const startedAt = new Date().toISOString();
    try {
      // A stored session is required: Steam answers the inventory endpoint with 401 without one.
      const snapshot = await this.publicInventory.fetch(account.steamId, this.privateSteam.sessionCookie(account));
      const incoming = snapshot.assets;
      warnings.push(...snapshot.warnings);
      const stored = this.db.listRawAssets(accountId).map((row) => ({
        id: String(row.id), steamAssetId: String(row.steamAssetId), classId: String(row.classId ?? ''), instanceId: String(row.instanceId ?? ''),
        marketHashName: String(row.marketHashName), quantity: Number(row.quantity), locationKey: row.locationKey ? String(row.locationKey) : undefined,
        missingCount: Number(row.missingCount), status: String(row.status)
      }));
      const diff = reconcileSnapshot(stored, incoming);
      const transaction = this.db.db.transaction(() => {
        for (const asset of diff.added) {
          const full = incoming.find((candidate) => candidate.steamAssetId === asset.steamAssetId)!;
          const catalogId = this.db.upsertCatalog(full);
          this.db.insertAsset(accountId, catalogId, full as unknown as Record<string, unknown>);
        }
        for (const item of diff.updated) {
          const incomingAsset = incoming.find((candidate) => candidate.steamAssetId === item.after.steamAssetId)!;
          // A location is only written when it already exists for this account. The public
          // connector hardcodes 'Steam Inventory', and letting that overwrite a storage
          // location discovered by the Game Coordinator sync would lose the placement.
          const locationId = item.after.locationKey ? this.db.findLocationId(accountId, item.after.locationKey) : undefined;
          this.db.updateAsset(item.before.id, incomingAsset as unknown as Record<string, unknown>, locationId);
        }
        for (const item of diff.missing) {
          this.db.markMissing(item.asset.id, item.nextMissingCount, item.depart);
          this.db.addIssue({ accountId, assetId: item.asset.id, kind: item.depart ? 'unmatched_departure' : 'missing_asset',
            title: item.depart ? 'Item left inventory' : 'Item missing from latest snapshot',
            detail: `${item.asset.marketHashName} needs a matching transaction or another successful snapshot.`, confidence: item.depart ? 0.7 : 0.35 });
        }
        const payloadHash = deterministicImportKey('snapshot', incoming.map((asset) => asset.steamAssetId));
        this.db.db.prepare('INSERT OR IGNORE INTO inventory_snapshots(id,account_id,observed_at,asset_count,payload_hash,source) VALUES(?,?,?,?,?,?)')
          .run(randomUUID(), accountId, new Date().toISOString(), incoming.length, payloadHash, 'steam-public');
      }); transaction();
      if (account.privateConnectorEnabled && this.privateSteam.hasSession(account)) {
        try { await this.syncPrivateHistory(accountId, warnings); } catch (error) { warnings.push(error instanceof Error ? error.message : String(error)); }
        try { await this.syncStorageUnits(accountId); } catch (error) { warnings.push(error instanceof Error ? error.message : String(error)); }
      }
      const completedAt = new Date().toISOString(); this.db.setAccountSyncState(accountId, warnings.length ? 'warning' : 'ok', completedAt);
      this.recordRun(accountId, 'ok', diff.added.length, diff.updated.length, diff.missing.length, startedAt, completedAt);
      return { accountId, added: diff.added.length, updated: diff.updated.length, missing: diff.missing.length, total: incoming.length, completedAt, warnings };
    } catch (error) {
      this.db.setAccountSyncState(accountId, 'error');
      this.recordRun(accountId, 'error', 0, 0, 0, startedAt, new Date().toISOString(), error instanceof Error ? error.message : String(error));
      throw error;
    }
    finally { this.running.delete(accountId); }
  }

  /**
   * Writes the sync_runs row. The table existed since schema v1 and was never read or written,
   * so a failed sync left no trace beyond the account badge; with a history you can see when a
   * rate limit or an expired session started, which is usually the first thing to diagnose.
   */
  private recordRun(accountId: string, status: string, added: number, updated: number, missing: number, startedAt: string, completedAt: string, error?: string) {
    try {
      this.db.db.prepare(`INSERT INTO sync_runs(id,account_id,source,status,started_at,completed_at,added,updated,missing,error)
        VALUES(?,?,'steam-public',?,?,?,?,?,?,?)`)
        .run(randomUUID(), accountId, status, startedAt, completedAt, added, updated, missing, error ?? null);
    } catch { /* history must never break a sync */ }
  }

  async syncStorageUnits(accountId: string) {
    const account = this.db.getAccount(accountId); if (!account) throw new Error('Account not found');
    const units = await this.gameCoordinator.fetchStorageUnits(account);
    const transaction = this.db.db.transaction(() => {
      for (const unit of units) {
        const locationId = this.db.ensureStorageLocation(accountId, unit.steamAssetId, unit.name);
        for (const item of unit.items) this.db.upsertGcAsset(accountId, locationId, item);
      }
    }); transaction();
  }

  async syncPrivateHistory(accountId: string, warnings: string[] = []) {
    const account = this.db.getAccount(accountId); if (!account) throw new Error('Account not found');
    const [market, inventory] = await Promise.all([this.privateSteam.fetchMarketHistory(account), this.privateSteam.fetchInventoryHistory(account)]);
    // Rows whose Steam date cannot be parsed are dropped instead of being stamped with
    // `now()`, which wrote a fabricated timestamp into the immutable ledger under a UNIQUE
    // source_key and permanently blocked the real event from ever being imported.
    const skipped = market.skipped + inventory.skipped;
    if (skipped) warnings.push(`${skipped} private history rows skipped (unreadable date)`);
    if (market.truncated) warnings.push('Steam market history reported no total count; the import may be incomplete');
    const insert = this.db.db.prepare(`INSERT OR IGNORE INTO ledger_events(id,account_id,type,source,source_key,occurred_at,amount_minor,currency,title,note,metadata_json,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
    const events = [...market.events, ...inventory.events];
    const transaction = this.db.db.transaction(() => {
      for (const event of events) insert.run(randomUUID(), accountId, event.type, 'steam-private', event.sourceKey, event.occurredAt,
        event.amountMinor, event.currency, event.title, null, JSON.stringify({ items: event.items, rawText: event.rawText }), new Date().toISOString());
    });
    transaction();
    return { imported: events.length, skipped };
  }

  /**
   * Prices one batch of catalog items, most valuable first, and advances the cursor.
   *
   * The previous version asked for `listCatalogForPricing(50)` — alphabetically first — every
   * cycle, and the providers sliced their request list to 50 as well. Every item past that
   * point was therefore valued at its cost basis forever, which for a skin tracker defeats the
   * purpose. The worklist is now ranked by staleness rather than by a cursor, so each cycle
   * covers whichever items the last one did not, and any single request stays small enough to
   * respect the rate limits the README warns about.
   */
  async syncPrices() {
    const settings = this.db.getSettings();
    const batchSize = Math.min(Math.max(settings.pricingBatchSize, 5), 200);
    const catalog = this.db.listCatalogForPricing(batchSize);
    const warnings: string[] = [];
    let priced = 0;
    if (catalog.length) {
      const names = catalog.map((item) => item.marketHashName);
      const catalogMap = new Map(catalog.map((item) => [item.marketHashName, item.id]));
      for (const providerId of settings.providerPriority) {
        const provider = this.priceProviders.get(providerId); if (!provider) continue;
        try {
          const quotes = await provider.getCurrentQuotes({ marketHashNames: names, currency: settings.currency });
          for (const quote of quotes) { const id = catalogMap.get(quote.marketHashName); if (id) { this.db.insertPriceQuote(id, quote); priced += 1; } }
        } catch (error) { warnings.push(`${providerId}: ${error instanceof Error ? error.message : String(error)}`); }
      }
    }
    const outstanding = this.db.countCatalogNeedingPrice(settings.currency);
    if (outstanding) warnings.push(`${outstanding} items still waiting for a price quote`);
    this.db.createSnapshot();
    return { requested: catalog.length, priced, warnings };
  }

  /**
   * Fills in missing item images. Deliberately user-triggered rather than scheduled: each item
   * costs one ~4.5 MB page read, so running this on a background cycle would hammer Steam for
   * a cosmetic field. Every result is cached, so an item is only ever fetched once.
   */
  async fetchMissingIcons(maxItems = 10, delayMs = 1200) {
    const resolver = new SteamItemImageResolver();
    const pending = this.db.listCatalogMissingIcons(maxItems);
    const warnings: string[] = [];
    let resolved = 0;
    for (const [index, item] of pending.entries()) {
      if (index > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      try {
        const iconUrl = await resolver.fetchIconUrl(item.marketHashName);
        if (iconUrl) { this.db.setCatalogIcon(item.id, iconUrl); resolved += 1; }
        else warnings.push(`No market listing found for "${item.marketHashName}"`);
      } catch (error) { warnings.push(`${item.marketHashName}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    return { requested: pending.length, resolved, remaining: this.db.countCatalogMissingIcons(), warnings };
  }

  /** Price refresh for every own account; watch accounts are priced as part of the global batch. */
  async syncPrivateAndStorage() {
    const results: string[] = [];
    for (const account of this.db.listAccounts()) {
      if (!account.privateConnectorEnabled || !this.privateSteam.hasSession(account)) continue;
      try { await this.syncPrivateHistory(account.id); results.push(`${account.displayName}: private history`); } catch (error) { results.push(`${account.displayName}: ${error instanceof Error ? error.message : String(error)}`); }
      try { await this.syncStorageUnits(account.id); } catch (error) { results.push(`${account.displayName}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    return results;
  }
}
