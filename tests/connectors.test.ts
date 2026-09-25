import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicInventoryConnector, inferCategory } from '@/main/connectors/publicInventory';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); });

const json = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;
const page = (assets: unknown[], more = false, lastAssetId?: string) => json({ success: 1, assets, descriptions: [], more_items: more ? 1 : 0, last_assetid: lastAssetId });

const asset = (id: string, quantity = 1) => ({ assetid: id, classid: `c-${id}`, instanceid: '0', amount: String(quantity) });

describe('PublicInventoryConnector pagination', () => {
  it('follows the cursor until Steam says there is no more', async () => {
    const cursors: Array<string | null> = [];
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      cursors.push(url.searchParams.get('start_assetid'));
      if (!url.searchParams.get('start_assetid')) return page([asset('1'), asset('2')], true, '2');
      if (url.searchParams.get('start_assetid') === '2') return page([asset('3')], true, '3');
      return page([asset('4')]);
    }) as typeof fetch;

    const { assets, warnings } = await new PublicInventoryConnector().fetch('76561198000000001');
    expect(assets.map((item) => item.steamAssetId)).toEqual(['1', '2', '3', '4']);
    expect(cursors).toEqual([null, '2', '3']);
    expect(warnings).toEqual([]);
  });

  it('stops on a cursor that stops advancing instead of burning every page', async () => {
    // A page that returns nothing new means the cursor is not moving. The loop used to keep
    // going for all 20 iterations on 30-second-timeout requests.
    let calls = 0;
    globalThis.fetch = vi.fn(async () => { calls += 1; return page([], true, 'stuck'); }) as typeof fetch;

    const { assets, warnings } = await new PublicInventoryConnector().fetch('76561198000000001');
    expect(assets).toHaveLength(0);
    expect(calls).toBe(1);
    expect(warnings[0]).toMatch(/stopped returning new inventory pages/);
  });

  it('stops when Steam keeps echoing the same last_assetid', async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => { calls += 1; return page([asset(`a${calls}`)], true, 'same'); }) as typeof fetch;
    await new PublicInventoryConnector().fetch('76561198000000001');
    expect(calls).toBe(2);
  });
});

describe('PublicInventoryConnector error handling', () => {
  it('distinguishes private, rate-limited and failed inventories', async () => {
    const connector = new PublicInventoryConnector();
    globalThis.fetch = vi.fn(async () => json({}, 403)) as typeof fetch;
    await expect(connector.fetch('1')).rejects.toThrow(/private or unavailable/);

    globalThis.fetch = vi.fn(async () => json({}, 429)) as typeof fetch;
    await expect(connector.fetch('1')).rejects.toThrow(/rate limit/);

    globalThis.fetch = vi.fn(async () => json({}, 500)) as typeof fetch;
    await expect(connector.fetch('1')).rejects.toThrow(/500/);

    globalThis.fetch = vi.fn(async () => json({ success: 0 })) as typeof fetch;
    await expect(connector.fetch('1')).rejects.toThrow(/unsuccessful/);
  });
});

describe('PublicInventoryConnector parsing', () => {
  it('extracts the icon, tags, tradability and quantity', async () => {
    globalThis.fetch = vi.fn(async () => json({
      success: 1, more_items: 0,
      assets: [{ assetid: '1', classid: 'c1', instanceid: '0', amount: '120' }],
      descriptions: [{
        classid: 'c1', instanceid: '0', name: 'AK-47 | Redline (Field-Tested)', market_hash_name: 'AK-47 | Redline (Field-Tested)',
        type: 'Rifle', icon_url: 'abc-hash', tradable: 1, marketable: 1,
        tags: [{ category: 'Type', internal_name: 'Rifle', localized_tag_name: 'Rifle' },
          { category: 'ItemSet', internal_name: 'set_phoenix', localized_tag_name: 'The Phoenix Collection' },
          { category: 'Rarity', internal_name: 'Classified', localized_tag_name: 'Classified' }]
      }]
    })) as typeof fetch;

    const { assets } = await new PublicInventoryConnector().fetch('1');
    const [item] = assets;
    expect(item).toMatchObject({
      steamAssetId: '1', quantity: 120, displayName: 'AK-47 | Redline (Field-Tested)',
      category: 'Rifle', collection: 'The Phoenix Collection', rarity: 'Classified', tradable: true
    });
    expect(item!.iconUrl).toBe('https://community.fastly.steamstatic.com/economy/image/abc-hash/256fx256f');
  });

  it('reports a locked item as not tradable and keeps the flag available downstream', async () => {
    globalThis.fetch = vi.fn(async () => json({
      success: 1, more_items: 0,
      assets: [{ assetid: '1', classid: 'c1', instanceid: '0', amount: '1' }],
      descriptions: [{ classid: 'c1', instanceid: '0', name: 'Sticker | Crown (Foil)', market_hash_name: 'Sticker | Crown (Foil)', type: 'Sticker', tradable: 0 }]
    })) as typeof fetch;
    const { assets } = await new PublicInventoryConnector().fetch('1');
    // This flag is what the holding now surfaces as "tradable" in the inventory table.
    expect(assets[0]!.tradable).toBe(false);
    expect(assets[0]!.payload).toMatchObject({ tradable: 0 });
  });

  it('survives an asset with no matching description', async () => {
    globalThis.fetch = vi.fn(async () => json({
      success: 1, more_items: 0, assets: [{ assetid: '1', classid: 'c1', instanceid: '0', amount: '1' }], descriptions: []
    })) as typeof fetch;
    const { assets } = await new PublicInventoryConnector().fetch('1');
    expect(assets[0]!.marketHashName).toBe('Unknown c1');
    expect(assets[0]!.tradable).toBe(false);
    expect(assets[0]!.iconUrl).toBeUndefined();
  });
});

describe('inferCategory', () => {
  it('classifies the CS2 item families', () => {
    // This is only the fallback used when Steam's `Type` tag is missing; a real AK-47 arrives
    // tagged "Rifle". The names here are chosen to contain the keywords the fallback keys on.
    expect(inferCategory('Dreams & Nightmares Case')).toBe('Container');
    expect(inferCategory('Sticker | Crown (Foil)')).toBe('Sticker');
    expect(inferCategory('★ Karambit | Doppler (Factory New)')).toBe('Knife');
    expect(inferCategory('★ Broken Fang Gloves')).toBe('Gloves');
    expect(inferCategory('Rifle')).toBe('Weapon');
    expect(inferCategory('AK-47 | Redline')).toBe('Other');
  });

  it('agrees with the database classifier, so a portfolio category rule matches either way', async () => {
    const { cleanupTempDirs, seedHolding, tempDatabase, WATCH_ID } = await import('./helpers');
    try {
      const db = tempDatabase();
      const account = db.addAccount({ steamId: WATCH_ID, displayName: 'Test', kind: 'watch' });
      seedHolding(db, { name: '★ Broken Fang Gloves', accountId: account.id, steamAssetId: 'g1' });
      // A rule keyed on the category must match whether the row came from the Steam connector
      // or from a manual ledger entry; two disagreeing classifiers broke exactly this.
      db.savePortfolio({ id: crypto.randomUUID(), name: 'Gloves', description: '', color: '#fff',
        rules: [{ field: 'category', operator: 'equals', value: 'Gloves' }], manualAssetIds: [] });
      expect(db.listPortfolios()[0]!.itemCount).toBe(1);
      expect(inferCategory('★ Broken Fang Gloves')).toBe('Gloves');
    } finally { cleanupTempDirs(); }
  });
});
