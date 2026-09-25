import { describe, expect, it } from 'vitest';
import { reconcileSnapshot, deterministicImportKey, type SnapshotAsset, type StoredAsset } from '@/core/reconciliation';

const incoming = (overrides: Partial<SnapshotAsset> & { steamAssetId: string }): SnapshotAsset => ({
  classId: 'c', instanceId: '0', marketHashName: 'AK-47 | Redline', quantity: 1, ...overrides
});
const stored = (overrides: Partial<StoredAsset> & { id: string; steamAssetId: string }): StoredAsset => ({
  classId: 'c', instanceId: '0', marketHashName: 'AK-47 | Redline', quantity: 1, missingCount: 0, status: 'active', ...overrides
});

describe('reconcileSnapshot', () => {
  it('classifies a first sighting as added', () => {
    const diff = reconcileSnapshot([], [incoming({ steamAssetId: '1' })]);
    expect(diff.added).toHaveLength(1);
    expect(diff.updated).toHaveLength(0);
    expect(diff.missing).toHaveLength(0);
  });

  it('does not report an unchanged asset as updated', () => {
    // `updated` used to contain every asset seen in both sets, so SyncResult.updated always
    // equalled the full inventory size and every row was rewritten on every sync.
    const diff = reconcileSnapshot([stored({ id: 'a', steamAssetId: '1' })], [incoming({ steamAssetId: '1' })]);
    expect(diff.updated).toHaveLength(0);
    expect(diff.added).toHaveLength(0);
  });

  it('reports a quantity change as updated', () => {
    const diff = reconcileSnapshot([stored({ id: 'a', steamAssetId: '1', quantity: 3 })], [incoming({ steamAssetId: '1', quantity: 4 })]);
    expect(diff.updated).toHaveLength(1);
    expect(diff.updated[0]).toMatchObject({ storageMove: false });
    expect(diff.updated[0]!.after.quantity).toBe(4);
  });

  it('reports a renamed item as updated', () => {
    const diff = reconcileSnapshot(
      [stored({ id: 'a', steamAssetId: '1', marketHashName: 'Old Name' })],
      [incoming({ steamAssetId: '1', marketHashName: 'New Name' })]);
    expect(diff.updated).toHaveLength(1);
  });

  it('flags a location change as a storage move', () => {
    const diff = reconcileSnapshot(
      [stored({ id: 'a', steamAssetId: '1', locationKey: 'Storage Unit' })],
      [incoming({ steamAssetId: '1', locationKey: 'Steam Inventory' })]);
    expect(diff.updated[0]).toMatchObject({ storageMove: true });
  });

  it('treats a stable location as no change', () => {
    const diff = reconcileSnapshot(
      [stored({ id: 'a', steamAssetId: '1', locationKey: 'Steam Inventory' })],
      [incoming({ steamAssetId: '1', locationKey: 'Steam Inventory' })]);
    expect(diff.updated).toHaveLength(0);
  });

  it('needs two consecutive misses before declaring a departure', () => {
    const first = reconcileSnapshot([stored({ id: 'a', steamAssetId: '1' })], []);
    expect(first.missing).toEqual([expect.objectContaining({ nextMissingCount: 1, depart: false })]);

    const second = reconcileSnapshot([stored({ id: 'a', steamAssetId: '1', missingCount: 1 })], []);
    expect(second.missing).toEqual([expect.objectContaining({ nextMissingCount: 2, depart: true })]);
  });

  it('handles additions, updates and departures in one pass', () => {
    const diff = reconcileSnapshot(
      [stored({ id: 'a', steamAssetId: '1', quantity: 1 }), stored({ id: 'b', steamAssetId: '2' })],
      [incoming({ steamAssetId: '1', quantity: 5 }), incoming({ steamAssetId: '3' })]);
    expect(diff.added.map((item) => item.steamAssetId)).toEqual(['3']);
    expect(diff.updated.map((item) => item.before.id)).toEqual(['a']);
    expect(diff.missing.map((item) => item.asset.id)).toEqual(['b']);
  });

  it('forgets the miss counter when an item reappears', () => {
    const diff = reconcileSnapshot([stored({ id: 'a', steamAssetId: '1', missingCount: 1 })], [incoming({ steamAssetId: '1' })]);
    expect(diff.missing).toHaveLength(0);
    expect(diff.updated).toHaveLength(0);
  });
});

describe('deterministicImportKey', () => {
  it('is stable across case and whitespace', () => {
    expect(deterministicImportKey('snapshot', ['AK-47 | Redline', 3])).toBe(deterministicImportKey('snapshot', ['  ak-47 | redline  ', 3]));
  });

  it('separates different inputs and sources', () => {
    const base = deterministicImportKey('snapshot', ['a', 1]);
    expect(base).not.toBe(deterministicImportKey('snapshot', ['a', 2]));
    expect(base).not.toBe(deterministicImportKey('ledger', ['a', 1]));
  });

  it('handles null and undefined parts', () => {
    expect(deterministicImportKey('snapshot', [null, undefined, 'x'])).toMatch(/^snapshot:[0-9a-f]{8}$/);
  });
});
