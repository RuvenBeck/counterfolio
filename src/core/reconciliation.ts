export interface SnapshotAsset {
  steamAssetId: string;
  classId: string;
  instanceId: string;
  marketHashName: string;
  quantity: number;
  locationKey?: string;
}

export interface StoredAsset extends SnapshotAsset { id: string; missingCount: number; status: string }

/**
 * Diffs a stored inventory against a fresh Steam snapshot.
 *
 * `updated` used to contain every asset present in both sets, which made `SyncResult.updated`
 * always equal the full inventory size and made `updateAsset` rewrite every row on every sync.
 * Only assets whose tracked fields actually changed are reported now, so the counter means
 * something and the write set stays limited to real changes.
 */
export function reconcileSnapshot(stored: StoredAsset[], incoming: SnapshotAsset[]) {
  const storedBySteamId = new Map(stored.map((asset) => [asset.steamAssetId, asset]));
  const incomingIds = new Set(incoming.map((asset) => asset.steamAssetId));
  const added: SnapshotAsset[] = [];
  const updated: Array<{ before: StoredAsset; after: SnapshotAsset; storageMove: boolean }> = [];
  const missing: Array<{ asset: StoredAsset; nextMissingCount: number; depart: boolean }> = [];

  for (const asset of incoming) {
    const previous = storedBySteamId.get(asset.steamAssetId);
    if (!previous) { added.push(asset); continue; }
    const storageMove = (previous.locationKey ?? undefined) !== (asset.locationKey ?? undefined);
    const changed = storageMove
      || previous.quantity !== asset.quantity
      || previous.marketHashName !== asset.marketHashName
      || previous.classId !== asset.classId
      || previous.instanceId !== asset.instanceId;
    if (changed) updated.push({ before: previous, after: asset, storageMove });
  }
  for (const asset of stored) {
    if (!incomingIds.has(asset.steamAssetId)) {
      const nextMissingCount = asset.missingCount + 1;
      missing.push({ asset, nextMissingCount, depart: nextMissingCount >= 2 });
    }
  }
  return { added, updated, missing };
}

export function deterministicImportKey(source: string, parts: Array<string | number | null | undefined>): string {
  const normalized = [source, ...parts].map((part) => String(part ?? '').trim().toLowerCase()).join('|');
  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${source}:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}
