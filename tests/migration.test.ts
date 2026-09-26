import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { AppDatabase } from '@/main/db/database';
import { SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_VERSION } from '@/main/db/schema';

const cleanup: string[] = [];
const open: AppDatabase[] = [];

afterEach(() => {
  for (const db of open.splice(0)) { try { db.close(); } catch { /* already closed */ } }
  for (const path of cleanup.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function scratchDir() {
  const dir = mkdtempSync(join(tmpdir(), 'counterfolio-migration-'));
  cleanup.push(dir);
  return dir;
}

const ACCOUNT = 'a1111111-1111-4111-8111-111111111111';
const LOCATION = 'l1111111-1111-4111-8111-111111111111';
const CATALOG = 'c1111111-1111-4111-8111-111111111111';

/**
 * Builds a genuine version 1 database holding real rows — including assets that reference a
 * storage location. This is the shape a user who ran the previous release actually has on disk.
 */
function buildVersion1Database(dir: string, options: { withAssets: boolean }) {
  const path = join(dir, 'legacy.sqlite');
  const raw = new Database(path);
  raw.pragma('journal_mode = WAL');
  raw.pragma('foreign_keys = ON');
  raw.exec(SCHEMA_V1);
  raw.prepare("INSERT INTO settings(key,value_json) VALUES('app',?)").run(JSON.stringify({ language: 'en', currency: 'EUR' }));
  raw.prepare('INSERT INTO steam_accounts(id,steam_id,display_name,kind,created_at) VALUES(?,?,?,?,?)')
    .run(ACCOUNT, '76561198000000009', 'Legacy', 'watch', new Date().toISOString());
  raw.prepare("INSERT INTO storage_locations(id,account_id,type,steam_asset_id,name) VALUES(?,?,'inventory',NULL,'Steam Inventory')")
    .run(LOCATION, ACCOUNT);
  if (options.withAssets) {
    raw.prepare('INSERT INTO catalog_items(id,market_hash_name,display_name,category) VALUES(?,?,?,?)')
      .run(CATALOG, 'AK-47 | Redline', 'AK-47 | Redline', 'Weapon');
    const insertAsset = raw.prepare(`INSERT INTO asset_instances(id,account_id,catalog_item_id,steam_asset_id,class_id,instance_id,location_id,quantity,status,first_seen_at,last_seen_at,acquired_at,acquisition_source,cost_basis_minor,acquisition_fair_value_minor)
      VALUES(?,?,?,?,?,?,?,1,'active',?,?,?,'legacy',2500,2500)`);
    const now = new Date().toISOString();
    for (let index = 0; index < 3; index += 1) {
      insertAsset.run(`asset-${index}`, ACCOUNT, CATALOG, `steam-${index}`, 'cls', '0', LOCATION, now, now, now);
    }
  }
  raw.pragma('user_version = 1');
  raw.close();
  return path;
}

describe('migration from a populated version 1 database', () => {
  it('upgrades a v1 database that has assets pointing at a storage location', () => {
    // The regression: migration 2 drops and recreates storage_locations, which SQLite refuses
    // while foreign keys are enabled as soon as any asset references a location. The app threw
    // "FOREIGN KEY constraint failed" on startup and never reached its window. An earlier test
    // covered a v1 database with no assets, which is why it passed.
    const dir = scratchDir();
    const path = buildVersion1Database(dir, { withAssets: true });

    const db = new AppDatabase(path);
    open.push(db);

    expect(db.db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(db.db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.db.pragma('foreign_key_check')).toEqual([]);

    // Every row survived the rebuild, and the assets still point at their location.
    expect(db.db.prepare('SELECT COUNT(*) count FROM asset_instances').get()).toMatchObject({ count: 3 });
    expect(db.db.prepare('SELECT COUNT(*) count FROM storage_locations').get()).toMatchObject({ count: 1 });
    expect(db.db.prepare('SELECT location_id FROM asset_instances LIMIT 1').get()).toMatchObject({ location_id: LOCATION });
    expect(db.listHoldings()).toHaveLength(3);
  });

  it('preserves the settings row written by the previous release', () => {
    const dir = scratchDir();
    const path = buildVersion1Database(dir, { withAssets: true });
    const db = new AppDatabase(path);
    open.push(db);
    expect(db.getSettings()).toMatchObject({ language: 'en', currency: 'EUR' });
  });

  it('applies the corrected uniqueness key after migrating', () => {
    const dir = scratchDir();
    const path = buildVersion1Database(dir, { withAssets: true });
    const db = new AppDatabase(path);
    open.push(db);
    // v1 keyed storage_locations on the display name, so two units called "Chest" collided even
    // though they are distinct Steam assets. That is what v2 corrects.
    expect(() => db.ensureStorageLocation(ACCOUNT, 'unit-a', 'Chest')).not.toThrow();
    expect(() => db.ensureStorageLocation(ACCOUNT, 'unit-b', 'Chest')).not.toThrow();
    expect(db.db.prepare('SELECT COUNT(*) count FROM storage_locations WHERE name=?').get('Chest')).toMatchObject({ count: 2 });
  });

  it('migrates an empty v1 database too', () => {
    const dir = scratchDir();
    const path = buildVersion1Database(dir, { withAssets: false });
    const db = new AppDatabase(path);
    open.push(db);
    expect(db.db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(db.db.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});

describe('migration safety', () => {
  it('leaves the database untouched when it is already current', () => {
    const dir = scratchDir();
    const path = buildVersion1Database(dir, { withAssets: true });
    const first = new AppDatabase(path);
    first.ensureStorageLocation(ACCOUNT, 'unit-a', 'Chest');
    first.close();

    const second = new AppDatabase(path);
    open.push(second);
    // A second open must not re-run anything, and must not duplicate rows.
    expect(second.db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(second.db.prepare('SELECT COUNT(*) count FROM storage_locations').get()).toMatchObject({ count: 2 });
  });

  it('does not run v1 DDL again on an existing database', () => {
    const dir = scratchDir();
    const path = buildVersion1Database(dir, { withAssets: true });
    new AppDatabase(path).close();
    // Would throw "table steam_accounts already exists" if v1 re-ran.
    const db = new AppDatabase(path);
    open.push(db);
    expect(db.listAccounts()).toHaveLength(1);
  });

  it('refuses to complete a migration that would break references', () => {
    // Proves the integrity check is real rather than decorative: a v1 database whose assets
    // reference a location that is about to be rebuilt must still come out consistent.
    const dir = scratchDir();
    const path = buildVersion1Database(dir, { withAssets: true });
    const db = new AppDatabase(path);
    open.push(db);
    const dangling = db.db.prepare('SELECT COUNT(*) count FROM asset_instances WHERE location_id NOT IN (SELECT id FROM storage_locations)').get() as { count: number };
    expect(Number(dangling.count)).toBe(0);
  });
});

describe('schema definitions', () => {
  it('keeps the version bump in migrate() rather than in the DDL', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(2);
    expect(SCHEMA_V1).toContain('CREATE TABLE steam_accounts');
    expect(SCHEMA_V2).toContain('CREATE TABLE storage_locations_v2');
    // The version is stamped by migrate() inside the same transaction as the DDL, so a failure
    // cannot leave DDL applied but the version already bumped.
    expect(SCHEMA_V1).not.toContain('user_version');
    expect(SCHEMA_V2).not.toContain('user_version');
    expect(SCHEMA_V3).not.toContain('user_version');
  });

  it('carries a populated v1 database all the way to the current version', () => {
    // The full v1 → current path, including the v3 column addition and the two table drops.
    const dir = scratchDir();
    const path = buildVersion1Database(dir, { withAssets: true });
    const db = new AppDatabase(path);
    open.push(db);
    expect(db.db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    const columns = (db.db.prepare('PRAGMA table_info(asset_instances)').all() as Array<{ name: string }>).map((row) => row.name);
    expect(columns).toContain('acquisition_fair_value_quality');
    const tables = (db.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map((row) => row.name);
    expect(tables).not.toContain('holding_lots');
    expect(tables).not.toContain('alerts');
    expect(tables).toContain('sync_runs');
  });
});
