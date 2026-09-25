import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppDatabase } from '@/main/db/database';

const cleanup: string[] = [];
afterEach(() => { for (const path of cleanup.splice(0)) rmSync(path, { recursive: true, force: true }); });

describe('local database', () => {
  it('persists accounts, immutable ledger events and overlapping portfolios', () => {
    const dir = mkdtempSync(join(tmpdir(), 'counterfolio-test-')); cleanup.push(dir); const db = new AppDatabase(join(dir, 'test.sqlite'));
    const account = db.addAccount({ steamId: '76561198000000001', displayName: 'Test', kind: 'watch' });
    db.addManualEvent({ accountId: account.id, type: 'market_purchase', marketHashName: 'AK-47 | Redline (Field-Tested)', quantity: 1, occurredAt: '2026-01-01T00:00:00.000Z', amountMinor: 5000, currency: 'EUR' });
    const holding = db.listHoldings()[0]!;
    db.savePortfolio({ id: crypto.randomUUID(), name: 'Rifles', description: '', color: '#fff', rules: [{ field: 'category', operator: 'equals', value: 'Weapon' }], manualAssetIds: [holding.id] });
    expect(db.dashboard()).toMatchObject({ costBasisMinor: 5000, holdingsCount: 1, coveragePercent: 100 });
    expect(db.listPortfolios()[0]).toMatchObject({ itemCount: 1, costBasisMinor: 5000 });
    expect(db.db.prepare('SELECT COUNT(*) count FROM ledger_events').get()).toMatchObject({ count: 1 });
    db.close();
  });
});
