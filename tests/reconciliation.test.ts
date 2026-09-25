import { describe, expect, it } from 'vitest';
import { deterministicImportKey, reconcileSnapshot, type StoredAsset } from '@/core/reconciliation';

const stored: StoredAsset[] = [{ id: 'local-1', steamAssetId: '100', classId: '10', instanceId: '0', marketHashName: 'AK-47 | Redline', quantity: 1, locationKey: 'Inventory', missingCount: 0, status: 'active' }];

describe('snapshot reconciliation', () => {
  it('classifies a storage move without creating a departure', () => {
    const result = reconcileSnapshot(stored, [{ steamAssetId: '100', classId: '10', instanceId: '0', marketHashName: 'AK-47 | Redline', quantity: 1, locationKey: 'Storage A' }]);
    expect(result.updated[0]?.storageMove).toBe(true); expect(result.missing).toHaveLength(0); expect(result.added).toHaveLength(0);
  });

  it('requires two misses before departure', () => {
    expect(reconcileSnapshot(stored, []).missing[0]).toMatchObject({ nextMissingCount: 1, depart: false });
    expect(reconcileSnapshot([{ ...stored[0]!, missingCount: 1 }], []).missing[0]).toMatchObject({ nextMissingCount: 2, depart: true });
  });

  it('creates stable idempotency keys', () => {
    expect(deterministicImportKey('steam', ['A', 10])).toBe(deterministicImportKey('steam', ['a', 10]));
    expect(deterministicImportKey('steam', ['A', 10])).not.toBe(deterministicImportKey('steam', ['B', 10]));
  });
});
