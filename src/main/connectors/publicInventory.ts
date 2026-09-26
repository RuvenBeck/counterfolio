import type { SnapshotAsset } from '@/core/reconciliation';
import { inferCategory } from '@/core/category';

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

  /**
   * `cookie` is the signed-in session, when there is one.
   *
   * Steam now answers the inventory endpoint with `401` for unauthenticated requests, even for
   * profiles whose inventory is public — verified against live public profiles, while control
   * requests to other Steam endpoints still return normally. Sending only a User-Agent therefore
   * fails for *every* account. With a QR-login session the request is authenticated and works;
   * a watch account added by SteamID64 has no session to offer and cannot be read any more.
   */
  async fetch(steamId: string, cookie?: string): Promise<{ assets: ConnectorAsset[]; warnings: string[] }> {
    const allAssets: SteamAsset[] = []; const descriptions = new Map<string, SteamDescription>();
    const warnings: string[] = [];
    let startAssetId: string | undefined;
    for (let page = 0; page < PublicInventoryConnector.maxPages; page += 1) {
      const url = new URL(`https://steamcommunity.com/inventory/${steamId}/730/2`);
      url.searchParams.set('l', 'english'); url.searchParams.set('count', '2000');
      if (startAssetId) url.searchParams.set('start_assetid', startAssetId);
      const headers: Record<string, string> = { 'User-Agent': 'Counterfolio/0.1 (+local read-only inventory tracker)' };
      if (cookie) headers.Cookie = cookie;
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
      if (response.status === 403) throw new Error('Steam reports this inventory as private or unavailable');
      if (response.status === 429) throw new Error('Steam rate limit reached; sync will retry later');
      if (response.status === 401) {
        throw new Error(cookie
          ? 'Steam rejected the stored session for this account. Reconnect with the QR login.'
          : 'Steam now requires a signed-in session for the inventory endpoint, so a watch account added by SteamID64 can no longer be read. Connect your own account with the QR login instead.');
      }
      if (!response.ok) throw new Error(`Steam inventory request failed (${response.status})`);
      const body = await response.json() as { success: number; assets?: SteamAsset[]; descriptions?: SteamDescription[]; more_items?: number; last_assetid?: string } | null;
      if (!body || typeof body !== 'object') throw new Error('Steam returned an unreadable inventory response');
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

export { inferCategory };
