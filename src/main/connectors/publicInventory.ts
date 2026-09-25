import type { SnapshotAsset } from '@/core/reconciliation';

interface SteamAsset { assetid: string; classid: string; instanceid: string; amount: string }
interface SteamDescription {
  classid: string; instanceid: string; name: string; market_hash_name?: string; type?: string; icon_url?: string;
  tradable?: number; marketable?: number; tags?: Array<{ category: string; internal_name: string; localized_tag_name: string }>;
  descriptions?: Array<{ type: string; value: string }>;
}

export interface ConnectorAsset extends SnapshotAsset {
  displayName: string; category: string; collection?: string; rarity?: string; iconUrl?: string; tradable: boolean;
  payload: Record<string, unknown>;
}

export class PublicInventoryConnector {
  readonly id = 'steam-public-inventory';
  static readonly maxPages = 20;

  async fetch(steamId: string): Promise<{ assets: ConnectorAsset[]; warnings: string[] }> {
    const allAssets: SteamAsset[] = []; const descriptions = new Map<string, SteamDescription>();
    const warnings: string[] = [];
    let startAssetId: string | undefined;
    for (let page = 0; page < PublicInventoryConnector.maxPages; page += 1) {
      const url = new URL(`https://steamcommunity.com/inventory/${steamId}/730/2`);
      url.searchParams.set('l', 'english'); url.searchParams.set('count', '2000');
      if (startAssetId) url.searchParams.set('start_assetid', startAssetId);
      const response = await fetch(url, { headers: { 'User-Agent': 'Counterfolio/0.1 (+local read-only inventory tracker)' }, signal: AbortSignal.timeout(30_000) });
      if (response.status === 403) throw new Error('Steam inventory is private or unavailable');
      if (response.status === 429) throw new Error('Steam rate limit reached; sync will retry later');
      if (!response.ok) throw new Error(`Steam inventory request failed (${response.status})`);
      const body = await response.json() as { success: number; assets?: SteamAsset[]; descriptions?: SteamDescription[]; more_items?: number; last_assetid?: string };
      if (!body.success) throw new Error('Steam returned an unsuccessful inventory response');
      const pageAssets = body.assets ?? [];
      allAssets.push(...pageAssets);
      for (const description of body.descriptions ?? []) descriptions.set(`${description.classid}_${description.instanceid}`, description);
      if (!body.more_items || !body.last_assetid) break;
      // A page that returns nothing new means the cursor is not advancing. Without this the
      // loop burned all 20 iterations on 30-second-timeout requests for a stuck cursor.
      if (pageAssets.length === 0 || body.last_assetid === startAssetId) { warnings.push('Steam stopped returning new inventory pages; the snapshot may be incomplete'); break; }
      startAssetId = body.last_assetid;
      if (page === PublicInventoryConnector.maxPages - 1) {
        warnings.push(`Inventory exceeds the ${PublicInventoryConnector.maxPages * 2000} item sync limit and was truncated`);
      }
    }
    const assets = allAssets.map((asset) => {
      const description = descriptions.get(`${asset.classid}_${asset.instanceid}`);
      const tags = description?.tags ?? [];
      return {
        steamAssetId: asset.assetid, classId: asset.classid, instanceId: asset.instanceid,
        marketHashName: description?.market_hash_name ?? description?.name ?? `Unknown ${asset.classid}`,
        displayName: description?.name ?? description?.market_hash_name ?? 'Unknown item', quantity: Number(asset.amount || 1),
        category: tag(tags, 'Type') ?? inferCategory(description?.type ?? description?.name ?? ''),
        collection: tag(tags, 'ItemSet'), rarity: tag(tags, 'Rarity'),
        iconUrl: description?.icon_url ? `https://community.fastly.steamstatic.com/economy/image/${description.icon_url}/256fx256f` : undefined,
        tradable: Boolean(description?.tradable), locationKey: 'Steam Inventory',
        payload: { tradable: description?.tradable, marketable: description?.marketable, type: description?.type, descriptions: description?.descriptions }
      };
    });
    return { assets, warnings };
  }
}

function tag(tags: SteamDescription['tags'], category: string) { return tags?.find((item) => item.category === category)?.localized_tag_name; }
export function inferCategory(value: string) {
  if (/case|capsule|container|package/i.test(value)) return 'Container';
  if (/sticker/i.test(value)) return 'Sticker';
  if (/knife|karambit|bayonet/i.test(value)) return 'Knife';
  if (/gloves/i.test(value)) return 'Gloves';
  if (/rifle|pistol|smg|sniper|shotgun|machinegun/i.test(value)) return 'Weapon';
  return 'Other';
}
