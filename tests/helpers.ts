import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppDatabase } from '@/main/db/database';
import { inferCategory } from '@/core/category';

const cleanup: string[] = [];
const open: AppDatabase[] = [];

/** Creates a throwaway database in a temp dir. Closed automatically by `cleanupTempDirs`. */
export function tempDatabase() {
  const dir = mkdtempSync(join(tmpdir(), 'counterfolio-test-'));
  cleanup.push(dir);
  const db = new AppDatabase(join(dir, 'test.sqlite'));
  open.push(db);
  return db;
}

export function cleanupTempDirs() {
  // Windows refuses to delete a directory that still holds an open file handle, and better-sqlite3
  // holds one for as long as the database is open.
  for (const db of open.splice(0)) { try { db.close(); } catch { /* already closed by the test */ } }
  for (const path of cleanup.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

export const WATCH_ID = '76561198000000001';

/** Adds a holding directly, bypassing the ledger, for tests that need a known asset. */
export function seedHolding(db: AppDatabase, options: { name: string; quantity?: number; costBasisMinor?: number; steamAssetId?: string; accountId: string; tradable?: boolean; category?: string }) {
  // Uses the same classifier the production write paths do, so category assertions here
  // reflect what a real row would carry.
  const catalogId = db.upsertCatalog({ marketHashName: options.name, displayName: options.name, category: options.category ?? inferCategory(options.name) });
  const id = db.insertAsset(options.accountId, catalogId, {
    steamAssetId: options.steamAssetId ?? `asset-${crypto.randomUUID()}`,
    classId: '', instanceId: '', quantity: options.quantity ?? 1,
    acquisitionSource: 'manual', payload: options.tradable === undefined ? {} : { tradable: options.tradable }
  });
  if (options.costBasisMinor) db.db.prepare('UPDATE asset_instances SET cost_basis_minor=?,acquisition_fair_value_minor=? WHERE id=?').run(options.costBasisMinor, options.costBasisMinor, id);
  return id;
}

export function quote(db: AppDatabase, catalogId: string, priceMinor: number, observedAt: string, provider = 'steam', currency = 'EUR') {
  db.insertPriceQuote(catalogId, { provider, priceMinor, currency, originalPriceMinor: priceMinor, originalCurrency: currency, fxRate: 1, observedAt, quality: 'live' });
}

export function hoursAgo(hours: number) { return new Date(Date.now() - hours * 3_600_000).toISOString(); }
