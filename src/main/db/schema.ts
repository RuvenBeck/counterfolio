/**
 * Schema definitions, exported so a test can build a genuine v1 database with data in it and
 * then open it with the current code. Constructing a v1 database by hand is the only honest way
 * to test a migration, and the upgrade path from v1 is exactly what broke.
 */

export const SCHEMA_VERSION = 3;

export const SCHEMA_V1 = `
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
export const SCHEMA_V2 = `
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

/**
 * v3 records how the acquisition fair value was derived, and drops two tables that were created
 * by v1 and never read or written by any code path. `sync_runs` is kept and is now written on
 * every sync, so it is a real audit trail rather than an empty shell.
 */
export const SCHEMA_V3 = `
  ALTER TABLE asset_instances ADD COLUMN acquisition_fair_value_quality TEXT NOT NULL DEFAULT 'manual';
  DROP TABLE IF EXISTS holding_lots;
  DROP TABLE IF EXISTS alerts;
  CREATE INDEX IF NOT EXISTS idx_sync_runs_account ON sync_runs(account_id, started_at DESC);
`;
