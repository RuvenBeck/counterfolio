import { randomUUID } from 'node:crypto';
import { load } from 'cheerio';
import { EAuthTokenPlatformType, LoginSession } from 'steam-session';
import type { SecretStore } from '@/main/security/secretStore';
import type { SteamAccount } from '@/shared/types';

type PendingLogin = { session: LoginSession; authenticated?: { steamId: string; refreshToken: string; cookies: string[] } };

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
      const cookies = await session.getWebCookies();
      record.authenticated = { steamId: session.steamID!.getSteamID64(), refreshToken: session.refreshToken!, cookies };
    });
    const start = await session.startWithQR();
    return { sessionId, qrUrl: start.qrChallengeUrl };
  }

  async pollQrLogin(sessionId: string): Promise<{ status: 'pending' | 'approved' | 'expired'; auth?: PendingLogin['authenticated'] }> {
    const record = this.pending.get(sessionId);
    if (!record) return { status: 'expired' };
    if (!record.authenticated) return { status: 'pending' };
    this.pending.delete(sessionId);
    this.secrets.set(`steam:${record.authenticated.steamId}:refresh`, record.authenticated.refreshToken);
    this.secrets.set(`steam:${record.authenticated.steamId}:cookies`, JSON.stringify(record.authenticated.cookies));
    return { status: 'approved', auth: record.authenticated };
  }

  hasSession(account: SteamAccount) { return this.secrets.has(`steam:${account.steamId}:refresh`); }

  async fetchMarketHistory(account: SteamAccount, maxPages = 20): Promise<PrivateHistoryEvent[]> {
    const cookies = this.readCookies(account); const events: PrivateHistoryEvent[] = [];
    for (let start = 0; start < maxPages * 100; start += 100) {
      const url = `https://steamcommunity.com/market/myhistory/render/?query=&start=${start}&count=100&norender=1`;
      const response = await fetch(url, { headers: { Cookie: cookies.join('; '), Referer: 'https://steamcommunity.com/market/', 'User-Agent': 'Counterfolio/0.1' }, signal: AbortSignal.timeout(30_000) });
      if (response.status === 429) throw new Error('Steam market history rate limited');
      if (!response.ok) throw new Error(`Steam market history failed (${response.status})`);
      const body = await response.json() as { success: boolean; results_html?: string; total_count?: number; assets?: unknown };
      const page = parseMarketHistory(body.results_html ?? ''); events.push(...page);
      if (page.length === 0 || start + 100 >= Number(body.total_count ?? 0)) break;
      await delay(1200);
    }
    return events;
  }

  async fetchInventoryHistory(account: SteamAccount): Promise<PrivateHistoryEvent[]> {
    const cookies = this.readCookies(account);
    const response = await fetch(`https://steamcommunity.com/profiles/${account.steamId}/inventoryhistory/?app%5B%5D=730&l=english`,
      { headers: { Cookie: cookies.join('; '), 'User-Agent': 'Counterfolio/0.1' }, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Steam inventory history failed (${response.status})`);
    const html = await response.text(); return parseInventoryHistory(html);
  }

  private readCookies(account: SteamAccount) {
    const value = this.secrets.get(`steam:${account.steamId}:cookies`);
    if (!value) throw new Error('Private Steam session is missing or expired');
    return JSON.parse(value) as string[];
  }
}

export function parseMarketHistory(html: string): PrivateHistoryEvent[] {
  const $ = load(html); const events: PrivateHistoryEvent[] = [];
  $('.market_recent_listing_row').each((index, element) => {
    const row = $(element); const text = row.text().replace(/\s+/g, ' ').trim();
    const name = row.find('.market_listing_item_name').first().text().trim() || 'Steam Market item';
    const dateText = row.find('.market_listing_listed_date').text().trim();
    const priceText = row.find('.market_listing_price').text().replace(/\s+/g, ' ').trim();
    const amountMinor = parseLocalizedMoney(priceText); const type = /sold/i.test(text) ? 'market_sale' : 'market_purchase';
    const sourceId = row.attr('id') ?? `${dateText}:${name}:${priceText}:${index}`;
    events.push({ sourceKey: `steam-market:${sourceId}`, type, title: name, occurredAt: parseSteamDate(dateText), amountMinor,
      currency: /\$/.test(priceText) ? 'USD' : /£/.test(priceText) ? 'GBP' : 'EUR', items: [name], rawText: text });
  });
  return events;
}

export function parseInventoryHistory(html: string): PrivateHistoryEvent[] {
  const $ = load(html); const events: PrivateHistoryEvent[] = [];
  $('.tradehistoryrow').each((index, element) => {
    const row = $(element); const text = row.text().replace(/\s+/g, ' ').trim();
    const items = row.find('.history_item_name, .tradehistory_items_withimages span').map((_, item) => $(item).text().trim()).get().filter(Boolean);
    const dateText = `${row.find('.tradehistory_date').first().text()} ${row.find('.tradehistory_timestamp').first().text()}`.trim();
    const type = /unlocked|container/i.test(text) ? 'case_opening' : /crafted|trade up/i.test(text) ? 'trade_up' : /traded/i.test(text) ? 'trade' : 'drop';
    const sourceId = row.attr('id') ?? `${dateText}:${text}:${index}`;
    events.push({ sourceKey: `steam-inventory:${sourceId}`, type, title: items[0] ?? 'Inventory activity', occurredAt: parseSteamDate(dateText),
      amountMinor: 0, currency: 'EUR', items, rawText: text });
  });
  return events;
}

function parseLocalizedMoney(value: string) {
  const match = value.match(/[\d.,]+/); if (!match) return 0;
  const raw = match[0]; const decimal = raw.lastIndexOf(',') > raw.lastIndexOf('.') ? ',' : '.';
  const normalized = raw.replace(decimal === ',' ? /\./g : /,/g, '').replace(decimal, '.');
  return Math.round(Number(normalized) * 100) || 0;
}
function parseSteamDate(value: string) { const parsed = Date.parse(value); return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString(); }
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
