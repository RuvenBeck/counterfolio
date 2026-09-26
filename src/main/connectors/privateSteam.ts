import { randomUUID } from 'node:crypto';
import { load } from 'cheerio';
import { EAuthTokenPlatformType, LoginSession } from 'steam-session';
import type { SecretStore } from '@/main/security/secretStore';
import type { SteamAccount } from '@/shared/types';

type PendingLogin = { session: LoginSession; authenticated?: { steamId: string; refreshToken: string; cookies: string[] }; failed?: boolean };

export interface PrivateHistoryEvent {
  sourceKey: string; type: 'market_purchase' | 'market_sale' | 'trade' | 'drop' | 'case_opening' | 'trade_up';
  title: string; occurredAt: string; amountMinor: number; currency: string; items: string[]; rawText: string;
}

export class PrivateSteamConnector {
  private readonly pending = new Map<string, PendingLogin>();
  constructor(private readonly secrets: SecretStore) {}

  async beginQrLogin() {
    const session = new LoginSession(EAuthTokenPlatformType.SteamClient, { machineId: true, machineFriendlyName: 'Counterfolio' });
    const sessionId = randomUUID(); const record: PendingLogin = { session }; this.pending.set(sessionId, record);
    session.on('authenticated', async () => {
      try {
        const steamId = session.steamID?.getSteamID64();
        const refreshToken = session.refreshToken;
        // Authenticated without a usable identity cannot be stored, and must not be reported as
        // a completed login: the non-null assertions used to throw inside this listener, where
        // nothing catches, turning into an unhandled rejection with no visible outcome.
        if (!steamId || !refreshToken) { record.failed = true; return; }
        record.authenticated = { steamId, refreshToken, cookies: await session.getWebCookies() };
      } catch { record.failed = true; }
    });
    const start = await session.startWithQR();
    return { sessionId, qrUrl: start.qrChallengeUrl };
  }

  async pollQrLogin(sessionId: string): Promise<{ status: 'pending' | 'approved' | 'expired'; auth?: PendingLogin['authenticated'] }> {
    const record = this.pending.get(sessionId);
    if (!record) return { status: 'expired' };
    if (record.failed) { this.pending.delete(sessionId); return { status: 'expired' }; }
    if (!record.authenticated) return { status: 'pending' };
    this.pending.delete(sessionId);
    this.secrets.set(`steam:${record.authenticated.steamId}:refresh`, record.authenticated.refreshToken);
    this.secrets.set(`steam:${record.authenticated.steamId}:cookies`, JSON.stringify(record.authenticated.cookies));
    return { status: 'approved', auth: record.authenticated };
  }

  hasSession(account: SteamAccount) { return this.secrets.has(`steam:${account.steamId}:refresh`); }

  /** Drops a login the user abandoned. Without this every cancelled QR code leaks a session. */
  cancelQrLogin(sessionId: string) { this.pending.delete(sessionId); }

  async fetchMarketHistory(account: SteamAccount, maxPages = 20): Promise<{ events: PrivateHistoryEvent[]; skipped: number; truncated: boolean }> {
    const cookies = this.readCookies(account); const events: PrivateHistoryEvent[] = []; let skipped = 0; let truncated = false;
    for (let start = 0; start < maxPages * 100; start += 100) {
      const url = `https://steamcommunity.com/market/myhistory/render/?query=&start=${start}&count=100&norender=1`;
      const response = await fetch(url, { headers: { Cookie: cookies.join('; '), Referer: 'https://steamcommunity.com/market/', 'User-Agent': 'Counterfolio/0.1' }, signal: AbortSignal.timeout(30_000) });
      if (response.status === 429) throw new Error('Steam market history rate limited');
      if (!response.ok) throw new Error(`Steam market history failed (${response.status})`);
      const body = await response.json() as { success: boolean; results_html?: string; total_count?: number; assets?: unknown };
      const page = parseMarketHistory(body.results_html ?? '');
      events.push(...page.events); skipped += page.skipped;
      if (page.events.length === 0) break;
      // `Number(undefined ?? 0)` is 0, so `start + 100 >= 0` was true on the first
      // iteration and the loop stopped after one page whenever Steam omitted `total_count`.
      // Only treat the total as authoritative when Steam actually sent a positive number.
      const total = Number(body.total_count);
      if (Number.isFinite(total) && total > 0) {
        if (start + 100 >= total) break;
      } else {
        truncated = true;
        if (start + 100 >= maxPages * 100) break;
      }
      await delay(1200);
    }
    return { events, skipped, truncated };
  }

  async fetchInventoryHistory(account: SteamAccount): Promise<{ events: PrivateHistoryEvent[]; skipped: number }> {
    const cookies = this.readCookies(account);
    const response = await fetch(`https://steamcommunity.com/profiles/${account.steamId}/inventoryhistory/?app%5B%5D=730&l=english`,
      { headers: { Cookie: cookies.join('; '), 'User-Agent': 'Counterfolio/0.1' }, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Steam inventory history failed (${response.status})`);
    return parseInventoryHistory(await response.text());
  }

  /** The raw Cookie header for this account, or undefined when no session is stored. */
  sessionCookie(account: SteamAccount) {
    const value = this.secrets.get(`steam:${account.steamId}:cookies`);
    if (!value) return undefined;
    try { return (JSON.parse(value) as string[]).join('; '); } catch { return undefined; }
  }

  private readCookies(account: SteamAccount) {
    const value = this.secrets.get(`steam:${account.steamId}:cookies`);
    if (!value) throw new Error('Private Steam session is missing or expired');
    return JSON.parse(value) as string[];
  }
}

export function parseMarketHistory(html: string): { events: PrivateHistoryEvent[]; skipped: number } {
  const $ = load(html); const events: PrivateHistoryEvent[] = []; let skipped = 0;
  $('.market_recent_listing_row').each((index, element) => {
    const row = $(element); const text = row.text().replace(/\s+/g, ' ').trim();
    const name = row.find('.market_listing_item_name').first().text().trim() || 'Steam Market item';
    const dateText = row.find('.market_listing_listed_date').text().trim();
    const priceText = row.find('.market_listing_price').text().replace(/\s+/g, ' ').trim();
    const occurredAt = parseSteamDate(dateText);
    if (!occurredAt) { skipped += 1; return; }
    const amountMinor = parseLocalizedMoney(priceText); const type = /sold/i.test(text) ? 'market_sale' : 'market_purchase';
    const sourceId = row.attr('id') ?? `${dateText}:${name}:${priceText}:${index}`;
    events.push({ sourceKey: `steam-market:${sourceId}`, type, title: name, occurredAt, amountMinor,
      currency: /\$/.test(priceText) ? 'USD' : /£/.test(priceText) ? 'GBP' : 'EUR', items: [name], rawText: text });
  });
  return { events, skipped };
}

export function parseInventoryHistory(html: string): { events: PrivateHistoryEvent[]; skipped: number } {
  const $ = load(html); const events: PrivateHistoryEvent[] = []; let skipped = 0;
  $('.tradehistoryrow').each((index, element) => {
    const row = $(element); const text = row.text().replace(/\s+/g, ' ').trim();
    const items = row.find('.history_item_name, .tradehistory_items_withimages span').map((_, item) => $(item).text().trim()).get().filter(Boolean);
    const dateText = `${row.find('.tradehistory_date').first().text()} ${row.find('.tradehistory_timestamp').first().text()}`.trim();
    const occurredAt = parseSteamDate(dateText);
    if (!occurredAt) { skipped += 1; return; }
    const type = /unlocked|container/i.test(text) ? 'case_opening' : /crafted|trade up/i.test(text) ? 'trade_up' : /traded/i.test(text) ? 'trade' : 'drop';
    const sourceId = row.attr('id') ?? `${dateText}:${text}:${index}`;
    events.push({ sourceKey: `steam-inventory:${sourceId}`, type, title: items[0] ?? 'Inventory activity', occurredAt,
      amountMinor: 0, currency: 'EUR', items, rawText: text });
  });
  return { events, skipped };
}

/**
 * Parses a localized Steam price into minor units.
 *
 * The previous version treated the last separator as the decimal point, so `"1.234"`
 * (European thousands) parsed as EUR 1.23 — off by a factor of 1000. Because the ledger is
 * append-only and `source_key` is UNIQUE, a mis-parsed row can never be corrected by
 * re-importing; it silently poisons P&L forever. Steam only ever renders two decimal places,
 * so a group of exactly three trailing digits is a thousands separator, not a fraction.
 */
export function parseLocalizedMoney(value: string) {
  const match = value.match(/[\d.,]+/);
  if (!match) return 0;
  const raw = match[0];
  const dotCount = (raw.match(/\./g) ?? []).length;
  const commaCount = (raw.match(/,/g) ?? []).length;
  let normalized: string;
  if (dotCount && commaCount) {
    // Both separator types present: the last one is the decimal point, the other is grouping.
    const decimal = raw.lastIndexOf('.') > raw.lastIndexOf(',') ? '.' : ',';
    normalized = raw.replace(decimal === ',' ? /\./g : /,/g, '').replace(decimal, '.');
  } else {
    const separator = dotCount ? '.' : ',';
    const count = dotCount + commaCount;
    if (count === 0) normalized = raw;
    // A decimal separator can only appear once, so repeats are always digit grouping.
    else if (count > 1) normalized = raw.replace(/[.,]/g, '');
    else {
      const loneIsThousands = raw.length - raw.lastIndexOf(separator) - 1 === 3;
      normalized = loneIsThousands ? raw.replace(/[.,]/g, '') : raw.replace(separator === ',' ? /\./g : /,/g, '').replace(separator, '.');
    }
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) || 0 : 0;
}

/**
 * Steam renders history dates in several locale-dependent shapes. An unparsable date used to
 * become `now()`, which wrote a fabricated timestamp into the immutable ledger where the
 * UNIQUE `source_key` would then block the real event from ever being imported again.
 * Returns null instead, and the callers drop the row and report the count.
 */
export function parseSteamDate(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  const withTime = Date.parse(`${trimmed} 12:00:00`);
  if (Number.isFinite(withTime)) return new Date(withTime).toISOString();
  return null;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
