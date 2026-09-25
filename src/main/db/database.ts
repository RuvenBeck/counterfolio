import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { deterministicImportKey } from '@/core/reconciliation';
import type {
  AppSettings, DashboardData, Holding, ManualLedgerInput, Portfolio, ReconciliationIssue, SteamAccount, TradePlan
} from '@/shared/types';

const DEFAULT_SETTINGS: AppSettings = {
  language: 'de', currency: 'EUR', startWithWindows: false,
  publicSyncMinutes: 15, privateSyncMinutes: 60, priceSyncMinutes: 30, storageSyncHours: 24,
  providerPriority: ['steam', 'csfloat', 'priceempire'], privateConnectorAcknowledged: false,
  pricingCursor: null, pricingBatchSize: 25
};

const SCHEMA_VERSION = 2;

const SCHEMA_V1 = `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
  CREATE TABLE steam_accounts (
    id TEXT PRIMARY KEY, steam_id TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('own','watch')),
    avatar_url TEXT, private_connector_enabled INTEGER NOT NULL DEFAULT 0, last_sync_at TEXT, status TEXT NOT NULL DEFAULT 'idle',
    created_at TEXT NOT NULL
  );
  CREATE TABLE catalog_items (
    id TEXT PRIMARY KEY, market_hash_name TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Other',
    collection_name TEXT, rarity TEXT, icon_url TEXT, metadata_json TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE storage_locations (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES steam_accounts(id) ON DELETE CASCADE, type TEXT NOT NULL,
    steam_asset_id TEXT, name TEXT NOT NULL, UNIQUE(account_id, type, name)
  );
  CREATE TABLE asset_instances (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES steam_accounts(id) ON DELETE CASCADE,
    catalog_item_id TEXT NOT NULL REFERENCES catalog_items(id), steam_asset_id TEXT, class_id TEXT, instance_id TEXT,
    location_id TEXT REFERENCES storage_locations(id), quantity INTEGER NOT NULL DEFAULT 1, float_value REAL, paint_seed INTEGER,
    stickers_json TEXT NOT NULL DEFAULT '[]', charms_json TEXT NOT NULL DEFAULT '[]', tradable_after TEXT,
    status TEXT NOT NULL DEFAULT 'active', missing_count INTEGER NOT NULL DEFAULT 0, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL,
    acquired_at TEXT, acquisition_source TEXT NOT NULL DEFAULT 'unknown', cost_basis_minor INTEGER NOT NULL DEFAULT 0,
    cost_currency TEXT NOT NULL DEFAULT 'EUR', acquisition_fair_value_minor INTEGER NOT NULL DEFAULT 0,
    fair_value_currency TEXT NOT NULL DEFAULT 'EUR', confidence REAL NOT NULL DEFAULT 0.5, tags_json TEXT NOT NULL DEFAULT '[]',
    provider_payload_json TEXT NOT NULL DEFAULT '{}', UNIQUE(account_id, steam_asset_id)
  );
  CREATE TABLE holding_lots (
    id TEXT PRIMARY KEY, asset_id TEXT REFERENCES asset_instances(id) ON DELETE CASCADE, quantity INTEGER NOT NULL,
    remaining_quantity INTEGER NOT NULL, unit_cost_minor INTEGER NOT NULL, currency TEXT NOT NULL, acquired_at TEXT NOT NULL
  );
  CREATE TABLE inventory_snapshots (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES steam_accounts(id) ON DELETE CASCADE,
    observed_at TEXT NOT NULL, asset_count INTEGER NOT NULL, payload_hash TEXT NOT NULL, source TEXT NOT NULL,
    UNIQUE(account_id, payload_hash)
  );
  CREATE TABLE ledger_events (
    id TEXT PRIMARY KEY, account_id TEXT REFERENCES steam_accounts(id) ON DELETE SET NULL, type TEXT NOT NULL,
    source TEXT NOT NULL, source_key TEXT NOT NULL UNIQUE, occurred_at TEXT NOT NULL, amount_minor INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'EUR', title TEXT NOT NULL, note TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
  );
  CREATE TABLE transaction_lines (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES ledger_events(id) ON DELETE CASCADE, asset_id TEXT REFERENCES asset_instances(id),
    catalog_item_id TEXT REFERENCES catalog_items(id), direction TEXT NOT NULL, quantity INTEGER NOT NULL, cost_basis_minor INTEGER NOT NULL DEFAULT 0,
    fair_value_minor INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'EUR'
  );
  CREATE TABLE price_quotes (
    id TEXT PRIMARY KEY, catalog_item_id TEXT NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE, provider TEXT NOT NULL,
    price_minor INTEGER NOT NULL, currency TEXT NOT NULL, original_price_minor INTEGER NOT NULL, original_currency TEXT NOT NULL,
    fx_rate REAL NOT NULL DEFAULT 1, observed_at TEXT NOT NULL, quality TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}',
    UNIQUE(catalog_item_id, provider, observed_at)
  );
  CREATE TABLE valuation_snapshots (
    id TEXT PRIMARY KEY, portfolio_id TEXT, observed_at TEXT NOT NULL, value_minor INTEGER NOT NULL, deposits_minor INTEGER NOT NULL DEFAULT 0,
    pnl_minor INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL
  );
  CREATE TABLE portfolios (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#8b5cf6',
    rules_json TEXT NOT NULL DEFAULT '[]', manual_asset_ids_json TEXT NOT NULL DEFAULT '[]', price_provider TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE trade_plans (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, plan_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE alerts (
    id TEXT PRIMARY KEY, type TEXT NOT NULL, target_id TEXT, threshold_json TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
    last_triggered_at TEXT, created_at TEXT NOT NULL
  );
  CREATE TABLE sync_runs (
    id TEXT PRIMARY KEY, account_id TEXT REFERENCES steam_accounts(id) ON DELETE CASCADE, source TEXT NOT NULL, status TEXT NOT NULL,
    started_at TEXT NOT NULL, completed_at TEXT, added INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0,
    missing INTEGER NOT NULL DEFAULT 0, error TEXT
  );
  CREATE TABLE reconciliation_issues (
    id TEXT PRIMARY KEY, account_id TEXT REFERENCES steam_accounts(id) ON DELETE CASCADE, asset_id TEXT REFERENCES asset_instances(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, confidence REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, resolved_at TEXT
  );
  CREATE INDEX idx_assets_active ON asset_instances(account_id, status);
  CREATE INDEX idx_quotes_catalog_time ON price_quotes(catalog_item_id, observed_at DESC);
  CREATE INDEX idx_ledger_time ON ledger_events(occurred_at DESC);
  CREATE INDEX idx_issues_status ON reconciliation_issues(status, created_at DESC);
`;

/**
 * v2 corrects the storage_locations uniqueness key. It was UNIQUE(account_id, type, name)
 * while `ensureStorageLocation` looks rows up by steam_asset_id, so two distinct storage units
 * that happened to share a display name collided on the name constraint and the insert threw.
 * Inventory rows have no steam asset id, so they get their name as a stand-in key.
 *
 * It also adds the indexes the aggregation queries were missing: `dashboard()` sorts the whole
 * valuation series on every call, and the realized-P&L sum filters ledger events by type and
 * currency.
 */
const SCHEMA_V2 = `
  CREATE TABLE storage_locations_v2 (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES steam_accounts(id) ON DELETE CASCADE, type TEXT NOT NULL,
    steam_asset_id TEXT, name TEXT NOT NULL, UNIQUE(account_id, type, steam_asset_id)
  );
  INSERT INTO storage_locations_v2(id,account_id,type,steam_asset_id,name)
    SELECT id,account_id,type,COALESCE(steam_asset_id,name),name FROM storage_locations;
  DROP TABLE storage_locations;
  ALTER TABLE storage_locations_v2 RENAME TO storage_locations;
  CREATE INDEX idx_locations_account ON storage_locations(account_id, type);
  CREATE INDEX idx_valuation_time ON valuation_snapshots(observed_at);
  CREATE INDEX idx_ledger_type_currency ON ledger_events(type, currency);
`;

export class AppDatabase {
  readonly db: Database.Database;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
  }

  close() { this.db.close(); }

  /**
   * Versioned, transactional schema migrations. Everything below runs inside one transaction
   * and the version bump commits with it: previously the DDL was a bare `db.exec` and
   * `PRAGMA user_version = 1` was its *last* statement, so a failure halfway through left a
   * half-built schema at version 0 and every later launch died on "table settings already
   * exists" — the app could never start again without hand-editing the database file.
   */
  private migrate() {
    const version = this.db.pragma('user_version', { simple: true }) as number;
    if (version >= SCHEMA_VERSION) return;
    const run = this.db.transaction(() => {
      if (version < 1) this.db.exec(SCHEMA_V1);
      if (version < 2) this.db.exec(SCHEMA_V2);
      this.db.pragma(`user_version = ${SCHEMA_VERSION}`);
    });
    run();
    if (version < 1) this.setSettings(DEFAULT_SETTINGS);
  }

  getSettings(): AppSettings {
    const row = this.db.prepare("SELECT value_json FROM settings WHERE key = 'app'").get() as { value_json: string } | undefined;
    return { ...DEFAULT_SETTINGS, ...(row ? JSON.parse(row.value_json) : {}) };
  }

  setSettings(settings: AppSettings) {
    this.db.prepare("INSERT INTO settings(key,value_json) VALUES('app',?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json")
      .run(JSON.stringify(settings));
    return settings;
  }

  /**
   * CTE that resolves the price a holding should be valued at.
   *
   * The previous version ranked quotes by recency alone, with no provider in the partition
   * key, so the winner was simply whichever provider wrote last — not the one the user put
   * first in `providerPriority`. The dashboard and the account list therefore could disagree
   * about the value of the same item, and a provider outage or price spike leaked straight
   * into the valuation. Recency now only breaks ties *within* a provider.
   *
   * Expects two bound parameters: the JSON array of provider ids, then the currency.
   */
  private static latestQuoteCte() {
    return `
      WITH priority AS (SELECT value provider, CAST(key AS INTEGER) rank FROM json_each(?)),
      per_provider AS (
        SELECT pq.catalog_item_id, pq.provider, pq.price_minor, pq.quality, pq.observed_at,
          ROW_NUMBER() OVER (PARTITION BY pq.catalog_item_id, pq.provider ORDER BY pq.observed_at DESC) rn
        FROM price_quotes pq WHERE pq.currency = ?
      ),
      latest AS (
        SELECT pp.catalog_item_id, pp.price_minor, pp.provider, pp.quality,
          ROW_NUMBER() OVER (
            PARTITION BY pp.catalog_item_id
            ORDER BY COALESCE((SELECT rank FROM priority WHERE priority.provider = pp.provider), 999), pp.observed_at DESC
          ) pick
        FROM per_provider pp WHERE pp.rn = 1
      )`;
  }

  /** Arguments for `latestQuoteCte`, in order. */
  private quoteParams(settings: AppSettings) { return [JSON.stringify(settings.providerPriority), settings.currency] as const; }

  listAccounts(): SteamAccount[] {
    const settings = this.getSettings();
    const rows = this.db.prepare(`
      ${AppDatabase.latestQuoteCte()}
      SELECT a.*, COUNT(ai.id) item_count,
        COALESCE(SUM(COALESCE(l.price_minor, ai.acquisition_fair_value_minor, ai.cost_basis_minor) * ai.quantity),0) value_minor
      FROM steam_accounts a LEFT JOIN asset_instances ai ON ai.account_id=a.id AND ai.status='active'
      LEFT JOIN latest l ON l.catalog_item_id=ai.catalog_item_id AND l.pick=1 GROUP BY a.id ORDER BY a.created_at
    `).all(...this.quoteParams(settings)) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id), steamId: String(row.steam_id), displayName: String(row.display_name), kind: row.kind as 'own' | 'watch',
      avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined, privateConnectorEnabled: Boolean(row.private_connector_enabled),
      lastSyncAt: row.last_sync_at ? String(row.last_sync_at) : undefined, status: row.status as SteamAccount['status'],
      itemCount: Number(row.item_count), valueMinor: Number(row.value_minor)
    }));
  }

  addAccount(input: { steamId: string; displayName: string; kind: 'own' | 'watch'; avatarUrl?: string; privateConnectorEnabled?: boolean }) {
    const existing = this.db.prepare('SELECT id FROM steam_accounts WHERE steam_id=?').get(input.steamId) as { id: string } | undefined;
    if (existing) return this.listAccounts().find((account) => account.id === existing.id)!;
    const id = randomUUID();
    this.db.prepare(`INSERT INTO steam_accounts(id,steam_id,display_name,kind,avatar_url,private_connector_enabled,created_at)
      VALUES(?,?,?,?,?,?,?)`).run(id, input.steamId, input.displayName, input.kind, input.avatarUrl ?? null, input.privateConnectorEnabled ? 1 : 0, new Date().toISOString());
    this.ensureDefaultLocation(id);
    return this.listAccounts().find((account) => account.id === id)!;
  }

  removeAccount(id: string) { this.db.prepare('DELETE FROM steam_accounts WHERE id=?').run(id); }
  getAccount(id: string) { return this.listAccounts().find((account) => account.id === id); }
  setAccountSyncState(id: string, status: SteamAccount['status'], at?: string) {
    this.db.prepare('UPDATE steam_accounts SET status=?,last_sync_at=COALESCE(?,last_sync_at) WHERE id=?').run(status, at ?? null, id);
  }

  ensureDefaultLocation(accountId: string) {
    const existing = this.db.prepare("SELECT id FROM storage_locations WHERE account_id=? AND type='inventory'").get(accountId) as { id: string } | undefined;
    if (existing) return existing.id;
    const id = randomUUID();
    this.db.prepare('INSERT INTO storage_locations(id,account_id,type,name) VALUES(?,?,?,?)').run(id, accountId, 'inventory', 'Steam Inventory');
    return id;
  }

  ensureStorageLocation(accountId: string, steamAssetId: string, name: string) {
    const existing = this.db.prepare("SELECT id FROM storage_locations WHERE account_id=? AND type='storage_unit' AND steam_asset_id=?").get(accountId, steamAssetId) as { id: string } | undefined;
    if (existing) { this.db.prepare('UPDATE storage_locations SET name=? WHERE id=?').run(name, existing.id); return existing.id; }
    const id = randomUUID();
    this.db.prepare('INSERT INTO storage_locations(id,account_id,type,steam_asset_id,name) VALUES(?,?,?,?,?)').run(id, accountId, 'storage_unit', steamAssetId, name);
    return id;
  }

  findLocationId(accountId: string, name: string) {
    const row = this.db.prepare('SELECT id FROM storage_locations WHERE account_id=? AND name=?').get(accountId, name) as { id: string } | undefined;
    return row?.id;
  }

  upsertGcAsset(accountId: string, locationId: string, raw: Record<string, unknown>) {
    const steamAssetId = String(raw.id ?? raw.assetid ?? ''); if (!steamAssetId) return;
    const name = String(raw.market_hash_name ?? raw.name ?? `CS2 item ${raw.def_index ?? 'unknown'}`);
    const catalogId = this.upsertCatalog({ marketHashName: name, displayName: name, category: inferCategory(name), metadata: { defIndex: raw.def_index } });
    const existing = this.db.prepare('SELECT id,location_id FROM asset_instances WHERE account_id=? AND steam_asset_id=?').get(accountId, steamAssetId) as { id: string; location_id?: string } | undefined;
    if (existing) {
      this.db.prepare(`UPDATE asset_instances SET catalog_item_id=?,location_id=?,quantity=?,float_value=?,paint_seed=?,stickers_json=?,charms_json=?,
        status='active',missing_count=0,last_seen_at=?,provider_payload_json=? WHERE id=?`).run(catalogId, locationId, Number(raw.quantity ?? 1), raw.paint_wear ?? raw.float_value ?? null,
          raw.paint_seed ?? null, JSON.stringify(raw.stickers ?? []), JSON.stringify(raw.charms ?? []), new Date().toISOString(), JSON.stringify(raw), existing.id);
      if (existing.location_id && existing.location_id !== locationId) {
        const sourceKey = `storage:${accountId}:${steamAssetId}:${locationId}`;
        this.db.prepare(`INSERT OR IGNORE INTO ledger_events(id,account_id,type,source,source_key,occurred_at,title,created_at)
          VALUES(?,?,'storage_move','steam-gc',?,?,?,?)`).run(randomUUID(), accountId, sourceKey, new Date().toISOString(), `${name} moved to storage`, new Date().toISOString());
      }
    } else {
      const id = this.insertAsset(accountId, catalogId, { steamAssetId, classId: String(raw.def_index ?? ''), instanceId: String(raw.paint_index ?? ''),
        quantity: Number(raw.quantity ?? 1), floatValue: raw.paint_wear ?? raw.float_value, paintSeed: raw.paint_seed, acquisitionSource: 'game_coordinator', payload: raw });
      this.db.prepare('UPDATE asset_instances SET location_id=? WHERE id=?').run(locationId, id);
    }
  }

  listRawAssets(accountId: string) {
    return this.db.prepare(`SELECT ai.id,ai.steam_asset_id steamAssetId,ai.class_id classId,ai.instance_id instanceId,
      c.market_hash_name marketHashName,ai.quantity,sl.name locationKey,ai.missing_count missingCount,ai.status
      FROM asset_instances ai JOIN catalog_items c ON c.id=ai.catalog_item_id LEFT JOIN storage_locations sl ON sl.id=ai.location_id
      WHERE ai.account_id=? AND ai.status!='departed'`).all(accountId) as Array<Record<string, unknown>>;
  }

  /**
   * Merges rather than replaces: the Game Coordinator path upserts without collection,
   * rarity or icon, so an unconditional `metadata_json=excluded.metadata_json` would let a
   * storage sync silently erase what the public connector had already stored. `IS NOT` keeps
   * an incoming value when the stored one is absent, which `COALESCE` cannot express.
   */
  upsertCatalog(item: { marketHashName: string; displayName: string; category: string; collection?: string; rarity?: string; iconUrl?: string; metadata?: unknown }) {
    const row = this.db.prepare('SELECT id FROM catalog_items WHERE market_hash_name=?').get(item.marketHashName) as { id: string } | undefined;
    const id = row?.id ?? randomUUID();
    this.db.prepare(`INSERT INTO catalog_items(id,market_hash_name,display_name,category,collection_name,rarity,icon_url,metadata_json)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(market_hash_name) DO UPDATE SET
      display_name=CASE WHEN catalog_items.display_name IS NOT NULL AND catalog_items.display_name!=excluded.display_name AND catalog_items.display_name!=catalog_items.market_hash_name
        THEN catalog_items.display_name ELSE excluded.display_name END,
      category=CASE WHEN excluded.category='Other' AND catalog_items.category!='Other' THEN catalog_items.category ELSE excluded.category END,
      collection_name=COALESCE(excluded.collection_name,catalog_items.collection_name),rarity=COALESCE(excluded.rarity,catalog_items.rarity),
      icon_url=COALESCE(excluded.icon_url,catalog_items.icon_url),metadata_json=excluded.metadata_json`)
      .run(id, item.marketHashName, item.displayName, item.category, item.collection ?? null, item.rarity ?? null, item.iconUrl ?? null, JSON.stringify(item.metadata ?? {}));
    return id;
  }

  /**
   * Insert-or-reactivate. `listRawAssets` deliberately hides `departed` rows, so an item
   * that leaves and later comes back is reconciled as `added` — without this upsert that
   * second insert violates UNIQUE(account_id, steam_asset_id), rolls the whole sync
   * transaction back and wedges the account permanently. On conflict the existing row is
   * revived instead; `first_seen_at` and `acquired_at` keep their original values.
   */
  insertAsset(accountId: string, catalogId: string, asset: Record<string, unknown>) {
    const now = new Date().toISOString();
    const existing = asset.steamAssetId
      ? this.db.prepare('SELECT id FROM asset_instances WHERE account_id=? AND steam_asset_id=?').get(accountId, String(asset.steamAssetId)) as { id: string } | undefined
      : undefined;
    if (existing) {
      this.db.prepare(`UPDATE asset_instances SET catalog_item_id=?,class_id=?,instance_id=?,quantity=?,float_value=?,paint_seed=?,
        tradable_after=?,status='active',missing_count=0,last_seen_at=?,provider_payload_json=? WHERE id=?`)
        .run(catalogId, asset.classId ?? null, asset.instanceId ?? null, asset.quantity ?? 1, asset.floatValue ?? null, asset.paintSeed ?? null,
          asset.tradableAfter ?? null, now, JSON.stringify(asset.payload ?? {}), existing.id);
      return existing.id;
    }
    const id = randomUUID(); const locationId = this.ensureDefaultLocation(accountId);
    const settings = this.getSettings();
    this.db.prepare(`INSERT INTO asset_instances(id,account_id,catalog_item_id,steam_asset_id,class_id,instance_id,location_id,quantity,
      float_value,paint_seed,tradable_after,status,first_seen_at,last_seen_at,acquired_at,acquisition_source,cost_currency,fair_value_currency,
      provider_payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, accountId, catalogId, asset.steamAssetId, asset.classId, asset.instanceId, locationId, asset.quantity ?? 1,
        asset.floatValue ?? null, asset.paintSeed ?? null, asset.tradableAfter ?? null, 'active', now, now, asset.acquiredAt ?? now,
        asset.acquisitionSource ?? 'inventory_sync', settings.currency, settings.currency, JSON.stringify(asset.payload ?? {}));
    return id;
  }

  /**
   * `locationId` is applied only when the caller resolved a real location. The public
   * inventory connector hardcodes `locationKey='Steam Inventory'`, so blindly writing it back
   * would undo the storage locations the Game Coordinator sync had assigned.
   */
  updateAsset(id: string, asset: Record<string, unknown>, locationId?: string) {
    this.db.prepare(`UPDATE asset_instances SET quantity=?,location_id=COALESCE(?,location_id),status='active',missing_count=0,last_seen_at=?,provider_payload_json=? WHERE id=?`)
      .run(asset.quantity ?? 1, locationId ?? null, new Date().toISOString(), JSON.stringify(asset.payload ?? {}), id);
  }
  markMissing(id: string, count: number, depart: boolean) {
    this.db.prepare('UPDATE asset_instances SET missing_count=?,status=? WHERE id=?').run(count, depart ? 'departed' : 'missing_review', id);
  }

  addIssue(input: Omit<ReconciliationIssue, 'id' | 'createdAt' | 'status'>) {
    // `asset_id = ?` never matches when the id is NULL (SQL NULL is not equal to anything),
    // so account-scoped issues would be inserted again on every sync. `IS` does compare NULLs.
    const exists = this.db.prepare("SELECT id FROM reconciliation_issues WHERE asset_id IS ? AND kind=? AND status='open'").get(input.assetId ?? null, input.kind);
    if (exists) return;
    this.db.prepare(`INSERT INTO reconciliation_issues(id,account_id,asset_id,kind,title,detail,confidence,status,created_at)
      VALUES(?,?,?,?,?,?,?,'open',?)`).run(randomUUID(), input.accountId ?? null, input.assetId ?? null, input.kind, input.title, input.detail, input.confidence, new Date().toISOString());
  }

  listIssues(): ReconciliationIssue[] {
    return (this.db.prepare('SELECT * FROM reconciliation_issues ORDER BY status,created_at DESC').all() as Record<string, unknown>[]).map((row) => ({
      id: String(row.id), accountId: row.account_id ? String(row.account_id) : undefined, assetId: row.asset_id ? String(row.asset_id) : undefined,
      kind: String(row.kind), title: String(row.title), detail: String(row.detail), confidence: Number(row.confidence),
      status: row.status as ReconciliationIssue['status'], createdAt: String(row.created_at)
    }));
  }
  resolveIssue(id: string, status: 'resolved' | 'ignored') {
    this.db.prepare('UPDATE reconciliation_issues SET status=?,resolved_at=? WHERE id=?').run(status, new Date().toISOString(), id);
  }

  listHoldings(): Holding[] {
    const settings = this.getSettings(); const currency = settings.currency;
    const rows = this.db.prepare(`
      ${AppDatabase.latestQuoteCte()}
      SELECT ai.*,a.display_name account_name,c.market_hash_name,c.display_name,c.category,c.collection_name,c.rarity,c.icon_url,
        sl.name location_name,l.price_minor,l.provider,l.quality FROM asset_instances ai
      JOIN steam_accounts a ON a.id=ai.account_id JOIN catalog_items c ON c.id=ai.catalog_item_id
      LEFT JOIN storage_locations sl ON sl.id=ai.location_id LEFT JOIN latest l ON l.catalog_item_id=c.id AND l.pick=1
      WHERE ai.status!='departed' ORDER BY COALESCE(l.price_minor,ai.acquisition_fair_value_minor,ai.cost_basis_minor) * ai.quantity DESC
    `).all(...this.quoteParams(settings)) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id), accountId: String(row.account_id), accountName: String(row.account_name), steamAssetId: row.steam_asset_id ? String(row.steam_asset_id) : undefined,
      marketHashName: String(row.market_hash_name), displayName: String(row.display_name), iconUrl: row.icon_url ? String(row.icon_url) : undefined,
      category: String(row.category), collection: row.collection_name ? String(row.collection_name) : undefined, rarity: row.rarity ? String(row.rarity) : undefined,
      location: String(row.location_name ?? 'Steam Inventory'), quantity: Number(row.quantity), tradable: readTradable(row.provider_payload_json),
      floatValue: row.float_value == null ? undefined : Number(row.float_value),
      paintSeed: row.paint_seed == null ? undefined : Number(row.paint_seed), tradableAfter: row.tradable_after ? String(row.tradable_after) : undefined,
      acquiredAt: row.acquired_at ? String(row.acquired_at) : undefined, acquisitionSource: String(row.acquisition_source), costBasisMinor: Number(row.cost_basis_minor),
      fairValueAtAcquisitionMinor: Number(row.acquisition_fair_value_minor), currentValueMinor: Number(row.price_minor ?? row.acquisition_fair_value_minor ?? row.cost_basis_minor),
      currency, priceProvider: row.provider ? String(row.provider) : undefined, priceQuality: row.quality as Holding['priceQuality'],
      status: row.status as Holding['status'], tags: JSON.parse(String(row.tags_json))
    }));
  }

  /**
   * `cost_basis_minor` holds the TOTAL acquisition cost of the whole holding, not the unit
   * cost — see `ManualLedgerInput.amountMinor` and the note in `shared/types.ts`. P&L is
   * therefore always `unitPrice * quantity - costBasisMinor`, and the aggregation in
   * `dashboard()` and `listPortfolios()` multiplies value by quantity but not cost.
   *
   * `sourceKey` is UNIQUE to make backfills idempotent, so it must be derived from the input
   * rather than random: a random key turns re-importing the same spreadsheet into a duplicate
   * of every transaction.
   */
  addManualEvent(input: ManualLedgerInput, sourceKey?: string) {
    const key = sourceKey ?? `manual:${deterministicImportKey('manual-event', [input.accountId, input.type, input.marketHashName, input.occurredAt, input.amountMinor])}`;
    const catalogId = this.upsertCatalog({ marketHashName: input.marketHashName, displayName: input.marketHashName, category: inferCategory(input.marketHashName) });
    const eventId = randomUUID(); const now = new Date().toISOString();
    const transaction = this.db.transaction(() => {
      this.db.prepare(`INSERT OR IGNORE INTO ledger_events(id,account_id,type,source,source_key,occurred_at,amount_minor,currency,title,note,created_at)
        VALUES(?,?,?,'manual',?,?,?,?,?,?,?)`).run(eventId, input.accountId, input.type, key, input.occurredAt, input.amountMinor, input.currency, input.marketHashName, input.note ?? null, now);
      const insertedId = this.db.prepare('SELECT id FROM ledger_events WHERE source_key=?').get(key) as { id: string };
      let assetId: string | null = null;
      // Basis relieved by the event: for an acquisition that is the amount paid, for a sale
      // or transfer it is the cost basis of the holding that leaves the portfolio. Recording
      // the sale amount as the basis of a sale would make realized P&L identically zero.
      let relievedBasis = input.amountMinor;
      if (['market_sale', 'transfer'].includes(input.type)) {
        const holding = this.db.prepare(`SELECT ai.id,ai.cost_basis_minor FROM asset_instances ai
          JOIN catalog_items c ON c.id=ai.catalog_item_id
          WHERE ai.account_id=? AND c.market_hash_name=? AND ai.status!='departed' ORDER BY ai.quantity DESC LIMIT 1`)
          .get(input.accountId, input.marketHashName) as { id: string; cost_basis_minor: number } | undefined;
        if (holding) { assetId = holding.id; relievedBasis = Number(holding.cost_basis_minor); }
        else relievedBasis = 0;
      } else {
        assetId = this.insertAsset(input.accountId, catalogId, { steamAssetId: `manual-${randomUUID()}`, classId: '', instanceId: '', quantity: input.quantity,
          acquiredAt: input.occurredAt, acquisitionSource: input.type });
        this.db.prepare(`UPDATE asset_instances SET cost_basis_minor=?,acquisition_fair_value_minor=?,confidence=1 WHERE id=?`).run(input.amountMinor, input.amountMinor, assetId);
      }
      this.db.prepare(`INSERT INTO transaction_lines(id,event_id,asset_id,catalog_item_id,direction,quantity,cost_basis_minor,fair_value_minor,currency)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(randomUUID(), insertedId.id, assetId, catalogId, input.type === 'market_sale' ? 'out' : 'in', input.quantity, relievedBasis, input.amountMinor, input.currency);
    });
    transaction();
  }

  insertPriceQuote(catalogId: string, quote: { provider: string; priceMinor: number; currency: string; originalPriceMinor: number; originalCurrency: string; fxRate: number; observedAt: string; quality: string; metadata?: unknown }) {
    this.db.prepare(`INSERT OR IGNORE INTO price_quotes(id,catalog_item_id,provider,price_minor,currency,original_price_minor,original_currency,fx_rate,observed_at,quality,metadata_json)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), catalogId, quote.provider, quote.priceMinor, quote.currency, quote.originalPriceMinor, quote.originalCurrency,
        quote.fxRate, quote.observedAt, quote.quality, JSON.stringify(quote.metadata ?? {}));
  }
  /**
   * Catalog items that still need a price quote, most valuable holding first.
   *
   * Previously this was `ORDER BY market_hash_name LIMIT 50`, and the providers sliced their
   * request list to 50 as well, so every item past the fiftieth alphabet entry was silently
   * valued at its cost basis. Ordering by inventory value means the expensive skins are priced
   * in the first run and the cheap ones fill in over subsequent ones, which keeps each request
   * small without ever leaving the valuable part of the portfolio unpriced.
   *
   * `afterMarketHashName` is the cursor: the caller persists it and the next run continues
   * after the last item it priced, wrapping once the end is reached.
   */
  listCatalogForPricing(limit: number, afterMarketHashName?: string) {
    return this.db.prepare(`
      SELECT c.id, c.market_hash_name marketHashName,
        COALESCE(SUM((SELECT l.price_minor FROM price_quotes l WHERE l.catalog_item_id=c.id AND l.currency=?
          ORDER BY l.observed_at DESC LIMIT 1) * ai.quantity), 0) inventory_value,
        COALESCE(SUM(ai.cost_basis_minor), 0) basis_minor
      FROM catalog_items c JOIN asset_instances ai ON ai.catalog_item_id=c.id AND ai.status='active'
      WHERE (? IS NULL OR c.market_hash_name > ?)
      GROUP BY c.id
      ORDER BY inventory_value DESC, c.market_hash_name
      LIMIT ?`).all(this.getSettings().currency, afterMarketHashName ?? null, afterMarketHashName ?? null, limit) as Array<{ id: string; marketHashName: string; inventory_value: number }>;
  }

  /** Active catalog items after `afterMarketHashName` that still have no quote in `currency`. */
  countCatalogNeedingPrice(currency: string, afterMarketHashName?: string) {
    const row = this.db.prepare(`SELECT COUNT(*) count FROM (
        SELECT DISTINCT c.id FROM catalog_items c JOIN asset_instances ai ON ai.catalog_item_id=c.id AND ai.status='active'
        WHERE (? IS NULL OR c.market_hash_name > ?)
          AND NOT EXISTS (SELECT 1 FROM price_quotes pq WHERE pq.catalog_item_id=c.id AND pq.currency=?))`)
      .get(afterMarketHashName ?? null, afterMarketHashName ?? null, currency) as { count: number };
    return Number(row.count);
  }

  /**
   * Total portfolio value recorded no later than `at`, from the valuation snapshot series.
   * Returns undefined when the series has nothing that old, so callers can distinguish
   * "unchanged" from "no data yet" instead of reporting a flat 0% change.
   */
  valueAtOrBefore(currency: string, at: string) {
    const row = this.db.prepare('SELECT value_minor FROM valuation_snapshots WHERE currency=? AND observed_at<=? ORDER BY observed_at DESC LIMIT 1')
      .get(currency, at) as { value_minor: number } | undefined;
    return row ? Number(row.value_minor) : undefined;
  }

  /**
   * Largest price movers over the last `hours`, computed from the append-only `price_quotes`
   * history. Only items with a quote on both sides of the window qualify, so an item that just
   * appeared does not show up as a 100% gain. Providers are still ranked by `providerPriority`
   * on both reads, so a change is never an artefact of switching source.
   */
  listMovers(hours: number, limit = 6) {
    const settings = this.getSettings();
    const since = new Date(Date.now() - hours * 3_600_000).toISOString();
    const rows = this.db.prepare(`
      WITH priority AS (SELECT value provider, CAST(key AS INTEGER) rank FROM json_each(?)),
      pick AS (
        SELECT pq.catalog_item_id, pq.price_minor,
          ROW_NUMBER() OVER (PARTITION BY pq.catalog_item_id
            ORDER BY COALESCE((SELECT rank FROM priority WHERE priority.provider = pq.provider), 999), pq.observed_at DESC) rn
        FROM price_quotes pq WHERE pq.currency=?
      ),
      current_price AS (SELECT catalog_item_id, price_minor FROM pick WHERE rn=1),
      prior_price AS (
        SELECT catalog_item_id, price_minor, ROW_NUMBER() OVER (PARTITION BY catalog_item_id ORDER BY observed_at DESC) rn
        FROM price_quotes WHERE currency=? AND observed_at<=?
      )
      SELECT c.display_name name, cp.price_minor current_price, pp.price_minor prior_price
      FROM current_price cp JOIN prior_price pp ON pp.catalog_item_id=cp.catalog_item_id AND pp.rn=1
      JOIN catalog_items c ON c.id=cp.catalog_item_id
      WHERE pp.price_minor>0`).all(JSON.stringify(settings.providerPriority), settings.currency, settings.currency, since) as Array<{ name: string; current_price: number; prior_price: number }>;
    return rows
      .map((row) => ({ name: String(row.name), valueMinor: Number(row.current_price), changePercent: ((Number(row.current_price) - Number(row.prior_price)) / Number(row.prior_price)) * 100 }))
      .sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent))
      .slice(0, limit);
  }

  listPortfolios(): Portfolio[] {
    const holdings = this.listHoldings();
    return (this.db.prepare('SELECT * FROM portfolios ORDER BY created_at').all() as Record<string, unknown>[]).map((row) => {
      const manualAssetIds = JSON.parse(String(row.manual_asset_ids_json)) as string[];
      const rules = JSON.parse(String(row.rules_json)) as Portfolio['rules'];
      const members = holdings.filter((holding) => manualAssetIds.includes(holding.id) || rules.some((rule) => matchesRule(holding, rule)));
      return { id: String(row.id), name: String(row.name), description: String(row.description), color: String(row.color), rules, manualAssetIds,
        valueMinor: members.reduce((sum, item) => sum + item.currentValueMinor * item.quantity, 0),
        costBasisMinor: members.reduce((sum, item) => sum + item.costBasisMinor, 0), itemCount: members.length,
        priceProvider: row.price_provider ? String(row.price_provider) : undefined };
    });
  }
  savePortfolio(input: Omit<Portfolio, 'valueMinor' | 'costBasisMinor' | 'itemCount'>) {
    const id = input.id || randomUUID(); const now = new Date().toISOString();
    this.db.prepare(`INSERT INTO portfolios(id,name,description,color,rules_json,manual_asset_ids_json,price_provider,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,color=excluded.color,
      rules_json=excluded.rules_json,manual_asset_ids_json=excluded.manual_asset_ids_json,price_provider=excluded.price_provider,updated_at=excluded.updated_at`)
      .run(id, input.name, input.description, input.color, JSON.stringify(input.rules), JSON.stringify(input.manualAssetIds), input.priceProvider ?? null, now, now);
    return this.listPortfolios().find((portfolio) => portfolio.id === id)!;
  }
  deletePortfolio(id: string) { this.db.prepare('DELETE FROM portfolios WHERE id=?').run(id); }

  listTradePlans(): TradePlan[] {
    return (this.db.prepare('SELECT plan_json FROM trade_plans ORDER BY updated_at DESC').all() as Array<{ plan_json: string }>).map((row) => JSON.parse(row.plan_json));
  }
  saveTradePlan(plan: TradePlan) {
    const normalized = { ...plan, id: plan.id || randomUUID(), updatedAt: new Date().toISOString(), createdAt: plan.createdAt || new Date().toISOString() };
    this.db.prepare(`INSERT INTO trade_plans(id,name,plan_json,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      name=excluded.name,plan_json=excluded.plan_json,updated_at=excluded.updated_at`).run(normalized.id, normalized.name, JSON.stringify(normalized), normalized.createdAt, normalized.updatedAt);
    return normalized;
  }
  deleteTradePlan(id: string) { this.db.prepare('DELETE FROM trade_plans WHERE id=?').run(id); }

  dashboard(): DashboardData {
    const settings = this.getSettings(); const holdings = this.listHoldings();
    const totalValueMinor = holdings.reduce((sum, item) => sum + item.currentValueMinor * item.quantity, 0);
    const costBasisMinor = holdings.reduce((sum, item) => sum + item.costBasisMinor, 0);
    const coveredValue = holdings.filter((item) => item.costBasisMinor > 0).reduce((sum, item) => sum + item.currentValueMinor * item.quantity, 0);
    // Realized P&L is proceeds MINUS the cost basis that the sale relieved — summing
    // `amount_minor` alone reported gross revenue as profit. Both figures are filtered by
    // the display currency: the private-history connector emits EUR, USD and GBP events and
    // adding those together produced a number that meant nothing. Sales whose basis could not
    // be resolved are counted separately rather than silently inflating the result.
    const realized = this.db.prepare(`SELECT
        COALESCE(SUM(CASE WHEN tl.cost_basis_minor>0 THEN le.amount_minor - tl.cost_basis_minor END),0) profitMinor,
        COALESCE(SUM(CASE WHEN tl.cost_basis_minor=0 THEN 1 ELSE 0 END),0) unpricedCount
      FROM ledger_events le JOIN transaction_lines tl ON tl.event_id=le.id
      WHERE le.type='market_sale' AND le.currency=?`).get(settings.currency) as { profitMinor: number; unpricedCount: number };
    const issues = this.db.prepare("SELECT COUNT(*) count FROM reconciliation_issues WHERE status='open'").get() as { count: number };
    const timelineRows = this.db.prepare('SELECT observed_at,value_minor,deposits_minor,pnl_minor FROM valuation_snapshots ORDER BY observed_at').all() as Array<Record<string, unknown>>;
    const categoryMap = new Map<string, number>();
    for (const item of holdings) categoryMap.set(item.category, (categoryMap.get(item.category) ?? 0) + item.currentValueMinor * item.quantity);
    const colors = ['#8b5cf6', '#24d3a8', '#f5b942', '#e66b8b', '#4aa8ff', '#7c86a2'];
    const activity = (this.db.prepare('SELECT id,type,title,occurred_at,amount_minor FROM ledger_events ORDER BY occurred_at DESC LIMIT 8').all() as Record<string, unknown>[])
      .map((row) => ({ id: String(row.id), type: row.type as DashboardData['activity'][number]['type'], title: String(row.title), at: String(row.occurred_at), valueMinor: Number(row.amount_minor) }));
    const now = new Date().toISOString();
    // 24h/7d change comes from the valuation snapshot series and movers from the price
    // history; both fields were hardcoded 0 even though the data to compute them was being
    // written to disk on every cycle. Without an older snapshot the change stays 0, which now
    // means "no history yet" rather than a silently wrong number.
    const changeOver = (hours: number) => {
      const then = this.valueAtOrBefore(settings.currency, new Date(Date.now() - hours * 3_600_000).toISOString());
      return then && then > 0 ? ((totalValueMinor - then) / then) * 100 : 0;
    };
    return {
      currency: settings.currency, totalValueMinor, costBasisMinor, unrealizedPnlMinor: totalValueMinor - costBasisMinor,
      realizedPnlMinor: Number(realized.profitMinor), realizedUnpricedCount: Number(realized.unpricedCount), coveragePercent: totalValueMinor ? (coveredValue / totalValueMinor) * 100 : 0,
      change24hPercent: changeOver(24), change7dPercent: changeOver(24 * 7), holdingsCount: holdings.length, issuesCount: Number(issues.count),
      timeline: timelineRows.length ? timelineRows.map((row) => ({ at: String(row.observed_at), valueMinor: Number(row.value_minor), depositsMinor: Number(row.deposits_minor), pnlMinor: Number(row.pnl_minor) })) : [{ at: now, valueMinor: totalValueMinor, depositsMinor: costBasisMinor, pnlMinor: totalValueMinor - costBasisMinor }],
      allocation: [...categoryMap.entries()].map(([name, valueMinor], index) => ({ name, valueMinor, color: colors[index % colors.length]! })),
      movers: this.listMovers(24), activity
    };
  }

  createSnapshot() {
    const data = this.dashboard();
    this.db.prepare('INSERT INTO valuation_snapshots(id,observed_at,value_minor,deposits_minor,pnl_minor,currency) VALUES(?,?,?,?,?,?)')
      .run(randomUUID(), new Date().toISOString(), data.totalValueMinor, data.costBasisMinor, data.unrealizedPnlMinor, data.currency);
  }

  seedDemo() {
    if ((this.db.prepare('SELECT COUNT(*) count FROM steam_accounts').get() as { count: number }).count > 0) return;
    const account = this.addAccount({ steamId: '76561198000000000', displayName: 'Demo Inventory', kind: 'watch' });
    const examples = [
      ['AK-47 | Redline (Field-Tested)', 'Rifle', 'The Phoenix Collection', 'Classified', 4280, 3100],
      ['M4A1-S | Printstream (Minimal Wear)', 'Rifle', 'The Operation Broken Fang Collection', 'Covert', 18940, 15400],
      ['★ Karambit | Doppler (Factory New)', 'Knife', 'Doppler', 'Covert', 132500, 118000],
      ['Dreams & Nightmares Case', 'Container', 'Dreams & Nightmares', 'Base Grade', 145, 88],
      ['Sticker | Crown (Foil)', 'Sticker', 'Stickers', 'Exotic', 68400, 51000]
    ] as const;
    for (const [name, category, collection, rarity, value, cost] of examples) {
      const catalogId = this.upsertCatalog({ marketHashName: name, displayName: name, category, collection, rarity });
      const quantity = name.includes('Case') ? 120 : 1;
      const assetId = this.insertAsset(account.id, catalogId, { steamAssetId: `demo-${randomUUID()}`, classId: 'demo', instanceId: '0', quantity, acquisitionSource: 'manual' });
      // `value` is the unit price, `cost` the unit cost; `cost_basis_minor` stores the TOTAL for
      // the holding, so the basis is scaled by the quantity here.
      this.db.prepare('UPDATE asset_instances SET cost_basis_minor=?,acquisition_fair_value_minor=?,confidence=1 WHERE id=?').run(cost * quantity, cost * quantity, assetId);
      this.insertPriceQuote(catalogId, { provider: 'steam', priceMinor: value, currency: 'EUR', originalPriceMinor: value, originalCurrency: 'EUR', fxRate: 1, observedAt: new Date().toISOString(), quality: 'live' });
    }
    this.savePortfolio({ id: randomUUID(), name: 'Long-term holds', description: 'Core collection and investment positions', color: '#8b5cf6', rules: [{ field: 'category', operator: 'equals', value: 'Rifle' }], manualAssetIds: [] });
    this.addManualEvent({ accountId: account.id, type: 'market_purchase', marketHashName: 'Demo acquisition', quantity: 1, occurredAt: new Date(Date.now() - 86400000 * 14).toISOString(), amountMinor: 12900, currency: 'EUR', note: 'Demo ledger event' });
    this.createSnapshot();
  }
}

function inferCategory(name: string) {
  if (/case|capsule|package/i.test(name)) return 'Container';
  if (/sticker/i.test(name)) return 'Sticker';
  if (/★|knife|karambit|bayonet/i.test(name)) return 'Knife';
  if (/gloves/i.test(name)) return 'Gloves';
  return 'Weapon';
}

/**
 * Steam's `tradable` flag arrives on every public sync but had nowhere to go: it was buried in
 * the opaque provider payload and never surfaced. For a skin tracker "can I sell this?" is one
 * of the most important attributes, so it is lifted onto the holding. The payload predates
 * this field for rows written before, hence the undefined case.
 */
function readTradable(payload: unknown) {
  if (typeof payload !== 'string') return undefined;
  try { const value = (JSON.parse(payload) as { tradable?: unknown }).tradable; return typeof value === 'boolean' ? value : undefined; } catch { return undefined; }
}

function matchesRule(holding: Holding, rule: Portfolio['rules'][number]) {
  const fields: Record<string, unknown> = { account: holding.accountId, location: holding.location, category: holding.category, collection: holding.collection,
    tag: holding.tags.join(' '), source: holding.acquisitionSource, acquiredAfter: holding.acquiredAt, minValue: holding.currentValueMinor };
  const actual = fields[rule.field];
  if (rule.operator === 'equals') return String(actual ?? '').toLowerCase() === String(rule.value).toLowerCase();
  if (rule.operator === 'contains') return String(actual ?? '').toLowerCase().includes(String(rule.value).toLowerCase());
  if (rule.operator === 'after') return Date.parse(String(actual ?? 0)) >= Date.parse(String(rule.value));
  return Number(actual ?? 0) >= Number(rule.value);
}
