import { afterEach, describe, expect, it, vi } from 'vitest';
import { CsfloatPriceProvider, FxService, PriceEmpireProvider, SteamPriceProvider } from '@/main/providers/providers';
import type { PriceProvider } from '@/core/pricing';

/** The providers only ever call `rate()`; the internal cache is irrelevant for these tests. */
const fixedFx = (rate = 1) => ({ rate: async () => rate }) as unknown as FxService;
/** Deterministic stand-in for SecretStore; the providers only ever call get(). */
const secrets = (values: Record<string, string> = {}) => ({ get: (key: string) => values[key] }) as never;

const jsonResponse = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

/** The Steam adapter throttles to one request per 1.25s; these tests don't test the wait. */
async function withoutThrottle<T>(run: () => Promise<T>): Promise<T> {
  vi.useFakeTimers();
  try { const pending = run(); await vi.runAllTimersAsync(); return await pending; } finally { vi.useRealTimers(); }
}

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); vi.useRealTimers(); });

describe('SteamPriceProvider', () => {
  it('requests every item it is given, with no hidden cap', async () => {
    const seen: string[] = [];
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      seen.push(new URL(String(input)).searchParams.get('market_hash_name') ?? '');
      return jsonResponse({ success: true, lowest_price: '€1,23' });
    }) as typeof fetch;

    // 60 items, past the old slice(0, 50), with fake timers because the adapter deliberately
    // throttles to one request per 1.25s.
    vi.useFakeTimers();
    const names = Array.from({ length: 60 }, (_, index) => `Item ${index}`);
    const pending = new SteamPriceProvider(fixedFx()).getCurrentQuotes({ marketHashNames: names, currency: 'EUR' });
    await vi.runAllTimersAsync();
    const quotes = await pending;

    // The adapter used to slice(0, 50), so items past the fiftieth were never requested at all.
    expect(seen).toHaveLength(60);
    expect(quotes).toHaveLength(60);
    expect(quotes[0]).toMatchObject({ provider: 'steam', originalCurrency: 'EUR', quality: 'live' });
  });

  it('parses the space thousands separator Steam actually sends', async () => {
    // Live response for a Karambit: "1 579,20€". The old pattern stopped at the space and read
    // EUR 1579.20 as EUR 1.00 — the single most damaging parsing bug in the price path.
    for (const raw of ['1 579,20€', '1 579,20€', '1 579,20€', '12 345,67€', '1 234 567,89€']) {
      globalThis.fetch = vi.fn(async () => jsonResponse({ success: true, lowest_price: raw })) as typeof fetch;
      const [quote] = await withoutThrottle(() => new SteamPriceProvider(fixedFx()).getCurrentQuotes({ marketHashNames: ['x'], currency: 'EUR' }));
      expect(quote!.priceMinor, raw).toBe(Math.round(Number(raw.replace(/[^0-9,.]/g, '').replace(',', '.')) * 100));
    }
  });

  it('parses a European price into minor units', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({ success: true, lowest_price: '€1.234,56' })) as typeof fetch;
    const [quote] = await withoutThrottle(() => new SteamPriceProvider(fixedFx()).getCurrentQuotes({ marketHashNames: ['x'], currency: 'EUR' }));
    expect(quote!.priceMinor).toBe(123_456);
  });

  it('falls back to the median price and then to nothing', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({ success: true, median_price: '€5,00' })) as typeof fetch;
    expect((await withoutThrottle(() => new SteamPriceProvider(fixedFx()).getCurrentQuotes({ marketHashNames: ['x'], currency: 'EUR' })))[0]!.priceMinor).toBe(500);

    globalThis.fetch = vi.fn(async () => jsonResponse({ success: false })) as typeof fetch;
    expect(await withoutThrottle(() => new SteamPriceProvider(fixedFx()).getCurrentQuotes({ marketHashNames: ['x'], currency: 'EUR' }))).toEqual([]);
  });

  it('stops the cycle on a rate limit instead of hammering Steam', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, 429));
    globalThis.fetch = fetchMock as typeof fetch;
    expect(await new SteamPriceProvider(fixedFx()).getCurrentQuotes({ marketHashNames: ['a', 'b', 'c'], currency: 'EUR' })).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('converts into the requested currency and records the FX rate', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({ success: true, lowest_price: '€10,00' })) as typeof fetch;
    const [quote] = await withoutThrottle(() => new SteamPriceProvider(fixedFx(1.1)).getCurrentQuotes({ marketHashNames: ['x'], currency: 'USD' }));
    expect(quote).toMatchObject({ originalPriceMinor: 1000, priceMinor: 1100, currency: 'USD', fxRate: 1.1 });
  });

  it('declares no historical capability', async () => {
    const provider = new SteamPriceProvider(fixedFx());
    expect(provider.capabilities).toEqual({ current: true, historical: false, instancePricing: false });
    expect(await provider.getHistoricalQuotes()).toEqual([]);
  });
});

describe('CsfloatPriceProvider', () => {
  it('returns nothing without a key instead of calling the API', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;
    expect(await new CsfloatPriceProvider(secrets(), fixedFx()).getCurrentQuotes({ marketHashNames: ['x'], currency: 'EUR' })).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('takes the lowest buy-now price and converts dollars to minor units', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse([{ price: 30 }, { price: 12.5 }, { price: 99 }])) as typeof fetch;
    const [bare] = await withoutThrottle(() => new CsfloatPriceProvider(secrets({ 'provider:csfloat': 'k' }), fixedFx())
      .getCurrentQuotes({ marketHashNames: ['x'], currency: 'USD' }));
    // CSFloat reports major units; treating the raw number as cents made every quote 100x too small.
    expect(bare!).toMatchObject({ priceMinor: 1250, originalPriceMinor: 1250, originalCurrency: 'USD' });

    globalThis.fetch = vi.fn(async () => jsonResponse({ data: [{ price: 7.25 }] })) as typeof fetch;
    const [wrapped] = await new CsfloatPriceProvider(secrets({ 'provider:csfloat': 'k' }), fixedFx())
      .getCurrentQuotes({ marketHashNames: ['x'], currency: 'USD' });
    expect(wrapped!.priceMinor).toBe(725);
  });

  it('sends the key as an Authorization header and skips failed responses', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse({}, 500));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const provider = new CsfloatPriceProvider(secrets({ 'provider:csfloat': 'secret-key' }), fixedFx());
    expect(await provider.getCurrentQuotes({ marketHashNames: ['x'], currency: 'USD' })).toEqual([]);
    const init = fetchMock.mock.calls[0]![1] as { headers: Record<string, string> } | undefined;
    expect(init?.headers.Authorization).toBe('secret-key');
  });
});

describe('PriceEmpireProvider', () => {
  it('matches requested names and takes the buff163 price', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse([
      { market_hash_name: 'AK-47 | Redline', prices: [{ provider_key: 'buff163', price: 235.5 }] },
      { market_hash_name: 'Not Mine', prices: [{ provider_key: 'buff163', price: 999 }] }
    ])) as typeof fetch;
    const quotes = await new PriceEmpireProvider(secrets({ 'provider:priceempire': 'k' }), fixedFx())
      .getCurrentQuotes({ marketHashNames: ['AK-47 | Redline'], currency: 'USD' });
    expect(quotes).toHaveLength(1);
    expect(quotes[0]).toMatchObject({ priceMinor: 23_550, originalCurrency: 'USD', provider: 'priceempire' });
  });

  it('throws on a failed request so the caller can surface it', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({}, 403)) as typeof fetch;
    await expect(new PriceEmpireProvider(secrets({ 'provider:priceempire': 'k' }), fixedFx())
      .getCurrentQuotes({ marketHashNames: ['x'], currency: 'USD' })).rejects.toThrow(/403/);
  });

  it('ignores rows without a buff163 price', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({ data: [{ market_hash_name: 'x', prices: [{ provider_key: 'other', price: 5 }] }] })) as typeof fetch;
    expect(await new PriceEmpireProvider(secrets({ 'provider:priceempire': 'k' }), fixedFx())
      .getCurrentQuotes({ marketHashNames: ['x'], currency: 'USD' })).toEqual([]);
  });
});

describe('FxService', () => {
  const rateResponse = (value: number) => ({ ok: true, status: 200, json: async () => ({ rates: { USD: value } }) }) as Response;

  it('short-circuits an identity conversion', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;
    expect(await new FxService().rate('EUR', 'EUR')).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('caches a rate instead of asking on every quote', async () => {
    const fetchMock = vi.fn(async () => rateResponse(1.1));
    globalThis.fetch = fetchMock as typeof fetch;
    const service = new FxService();
    expect(await service.rate('EUR', 'USD')).toBe(1.1);
    expect(await service.rate('EUR', 'USD')).toBe(1.1);
    expect(await service.rate('EUR', 'USD')).toBe(1.1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keys the cache per currency pair', async () => {
    const fetchMock = vi.fn(async () => rateResponse(1.2));
    globalThis.fetch = fetchMock as typeof fetch;
    const service = new FxService();
    await service.rate('EUR', 'USD'); await service.rate('GBP', 'USD');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('raises on a failed or missing rate rather than pricing at 1', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response) as typeof fetch;
    await expect(new FxService().rate('EUR', 'USD')).rejects.toThrow(/500/);

    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ rates: {} }) }) as Response) as typeof fetch;
    await expect(new FxService().rate('EUR', 'USD')).rejects.toThrow(/Missing FX rate/);
  });
});

describe('PriceProvider contract', () => {
  it('every provider declares its capabilities and returns an array', async () => {
    const providers: PriceProvider[] = [
      new SteamPriceProvider(fixedFx()),
      new CsfloatPriceProvider(secrets(), fixedFx()),
      new PriceEmpireProvider(secrets(), fixedFx())
    ];
    globalThis.fetch = vi.fn(async () => jsonResponse({ success: false })) as typeof fetch;
    for (const provider of providers) {
      expect(typeof provider.id).toBe('string');
      expect(provider.capabilities.current).toBe(true);
      expect(Array.isArray(await provider.getCurrentQuotes({ marketHashNames: [], currency: 'EUR' }))).toBe(true);
    }
  });
});
