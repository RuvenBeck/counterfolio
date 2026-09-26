import type { PriceProvider, PriceQuoteResult, PriceRequest } from '@/core/pricing';
import type { SecretStore } from '@/main/security/secretStore';

export class FxService {
  private cache = new Map<string, { rate: number; expires: number }>();
  async rate(from: string, to: string) {
    if (from === to) return 1;
    const key = `${from}:${to}`; const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.rate;
    const response = await fetch(`https://api.frankfurter.dev/v1/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`FX request failed (${response.status})`);
    const body = await response.json() as { rates: Record<string, number> }; const rate = body.rates[to];
    if (!rate) throw new Error(`Missing FX rate ${from}/${to}`);
    this.cache.set(key, { rate, expires: Date.now() + 6 * 60 * 60 * 1000 }); return rate;
  }
}

export class SteamPriceProvider implements PriceProvider {
  readonly id = 'steam';
  readonly capabilities = { current: true, historical: false, instancePricing: false };
  constructor(private readonly fx: FxService) {}
  async getCurrentQuotes(request: PriceRequest) {
    const results: PriceQuoteResult[] = [];
    // How many items a cycle covers is the caller's decision (SyncService.syncPrices batches by
    // inventory value). This adapter used to slice the list to 50 as a second, invisible cap
    // on top of that, which meant any item past the fiftieth was never priced.
    for (const marketHashName of request.marketHashNames) {
      const url = new URL('https://steamcommunity.com/market/priceoverview/');
      url.searchParams.set('appid', '730'); url.searchParams.set('currency', '3'); url.searchParams.set('market_hash_name', marketHashName);
      const response = await fetch(url, { headers: { 'User-Agent': 'Counterfolio/0.1' }, signal: AbortSignal.timeout(15_000) });
      if (response.status === 429) break;
      if (response.ok) {
        const body = await response.json() as { success: boolean; lowest_price?: string; median_price?: string };
        const originalPriceMinor = parsePrice(body.lowest_price ?? body.median_price ?? '');
        if (body.success && originalPriceMinor > 0) {
          const rate = await this.fx.rate('EUR', request.currency);
          results.push({ marketHashName, provider: this.id, priceMinor: Math.round(originalPriceMinor * rate), currency: request.currency,
            originalPriceMinor, originalCurrency: 'EUR', fxRate: rate, observedAt: new Date().toISOString(), quality: 'live', metadata: body });
        }
      }
      await delay(1250);
    }
    return results;
  }
  async getHistoricalQuotes() { return []; }
}

export class CsfloatPriceProvider implements PriceProvider {
  readonly id = 'csfloat'; readonly capabilities = { current: true, historical: false, instancePricing: true };
  constructor(private readonly secrets: SecretStore, private readonly fx: FxService) {}
  async getCurrentQuotes(request: PriceRequest) {
    const key = this.secrets.get('provider:csfloat'); if (!key) return [];
    const results: PriceQuoteResult[] = [];
    for (const marketHashName of request.marketHashNames) {
      const url = new URL('https://csfloat.com/api/v1/listings'); url.searchParams.set('market_hash_name', marketHashName);
      url.searchParams.set('limit', '10'); url.searchParams.set('sort_by', 'lowest_price'); url.searchParams.set('type', 'buy_now');
      const response = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(20_000) });
      if (!response.ok) continue;
      const body = await response.json() as Array<{ price: number }> | { data?: Array<{ price: number }> };
      const rows = Array.isArray(body) ? body : body.data ?? []; const lowest = rows.map((row) => row.price).filter(Number.isFinite).sort((a, b) => a - b)[0];
      if (lowest) {
        const rate = await this.fx.rate('USD', request.currency);
        // CSFloat reports prices in major units (dollars), not cents. This adapter treated the
        // raw number as minor units, so every CSFloat quote came out a factor of 100 too small —
        // and `originalPriceMinor` was wrong for the same reason.
        const originalPriceMinor = Math.round(lowest * 100);
        results.push({ marketHashName, provider: this.id, priceMinor: Math.round(originalPriceMinor * rate), currency: request.currency,
          originalPriceMinor, originalCurrency: 'USD', fxRate: rate, observedAt: new Date().toISOString(), quality: 'live' });
      }
      await delay(350);
    }
    return results;
  }
  async getHistoricalQuotes() { return []; }
}

export class PriceEmpireProvider implements PriceProvider {
  readonly id = 'priceempire'; readonly capabilities = { current: true, historical: false, instancePricing: false };
  constructor(private readonly secrets: SecretStore, private readonly fx: FxService) {}
  async getCurrentQuotes(request: PriceRequest) {
    const key = this.secrets.get('provider:priceempire'); if (!key) return [];
    const url = new URL('https://api.pricempire.com/v4/paid/items/prices');
    url.searchParams.set('app_id', '730'); url.searchParams.set('sources', 'buff163,buff163_buy'); url.searchParams.set('currency', 'USD');
    url.searchParams.set('avg', 'false'); url.searchParams.set('median', 'false'); url.searchParams.set('inflation_threshold', '-1');
    const response = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`PriceEmpire request failed (${response.status})`);
    const raw = await response.json() as unknown; const rows = Array.isArray(raw) ? raw : ((raw as { data?: unknown[] }).data ?? []);
    const wanted = new Set(request.marketHashNames); const rate = await this.fx.rate('USD', request.currency); const results: PriceQuoteResult[] = [];
    for (const row of rows as Array<Record<string, unknown>>) {
      const name = String(row.market_hash_name ?? ''); if (!wanted.has(name)) continue;
      const prices = (row.prices ?? []) as Array<Record<string, unknown>>; const provider = prices.find((price) => price.provider_key === 'buff163');
      if (!provider || provider.price == null) continue;
      const originalPriceMinor = Math.round(Number(provider.price) * 100);
      results.push({ marketHashName: name, provider: this.id, priceMinor: Math.round(originalPriceMinor * rate), currency: request.currency,
        originalPriceMinor, originalCurrency: 'USD', fxRate: rate, observedAt: new Date().toISOString(), quality: 'live', metadata: { source: 'buff163' } });
    }
    return results;
  }
  async getHistoricalQuotes() { return []; }
}

/**
 * Steam renders prices in the user's locale, so "1.234" is a thousand separator and "1,23" a
 * decimal. Treating the last separator as the decimal point read "1.234" as EUR 1.23 — the same
 * factor-of-1000 defect that was fixed in `parseLocalizedMoney`.
 */
function parsePrice(value: string) {
  // Steam's own priceoverview response for a Karambit was "1 579,20€" — a space as the
  // thousands separator. Matching only digits, dots and commas stopped at the space and read
  // EUR 1579.20 as EUR 1.00.
  const match = value.match(/[\d.,\s  ]+/); if (!match) return 0;
  const raw = match[0].replace(/[\s  ]/g, '');
  const dots = (raw.match(/\./g) ?? []).length;
  const commas = (raw.match(/,/g) ?? []).length;
  let normalized: string;
  if (dots && commas) {
    const decimal = raw.lastIndexOf('.') > raw.lastIndexOf(',') ? '.' : ',';
    normalized = raw.replace(decimal === ',' ? /\./g : /,/g, '').replace(decimal, '.');
  } else {
    const separator = dots ? '.' : ',';
    const count = dots + commas;
    // A decimal separator can only appear once, so repeats are always digit grouping.
    normalized = count === 0 ? raw
      : count > 1 ? raw.replace(/[.,]/g, '')
        : raw.length - raw.lastIndexOf(separator) - 1 === 3 ? raw.replace(/[.,]/g, '')
          : raw.replace(separator === ',' ? /\./g : /,/g, '').replace(separator, '.');
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) || 0 : 0;
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
