/**
 * Resolves an item's Steam image without any API key.
 *
 * The authoritative `icon_url` comes with the inventory description, but that endpoint answers
 * 401 without a session (verified against live Steam), so a watch account and the demo data
 * never receive one. The public market listing page still carries it, so it is read from there
 * for items that have no icon yet.
 *
 * The page is ~4.5 MB, so this is deliberately not part of any background cycle: it runs only
 * when the user asks for it, one item at a time, with a delay between requests, and the result
 * is cached in `catalog_items.icon_url` so an item is fetched at most once. Nothing here
 * circumvents an authentication control, a CAPTCHA, or a rate limit — the page is public.
 */
export class SteamItemImageResolver {
  readonly id = 'steam-market-page';

  /** One page read, returning the item's `icon_url`, or undefined when the item has no listing. */
  async fetchIconUrl(marketHashName: string): Promise<string | undefined> {
    const url = new URL(`https://steamcommunity.com/market/listings/730/${encodeURIComponent(marketHashName).replace(/%2F/g, '/')}`);
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36' },
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) throw new Error(`Steam market page returned ${response.status} for "${marketHashName}"`);
    const html = await response.text();
    // The page embeds the item's own description as escaped JSON.
    const match = /icon_url\\*"\s*:\s*\\*"([^"\\]+)/.exec(html);
    return match?.[1];
  }

  /** The image URL the renderer uses. Verified live: HTTP 200, image/png, ~31 KB. */
  static imageUrl(iconUrl: string, size = 256) {
    return `https://community.fastly.steamstatic.com/economy/image/${iconUrl}/${size}fx${size}f`;
  }
}
