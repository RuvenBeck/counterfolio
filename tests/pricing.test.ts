import { describe, expect, it } from 'vitest';
import { selectAcquisitionQuote, type PriceQuoteResult } from '@/core/pricing';

const quote = (at: string, priceMinor: number): PriceQuoteResult => ({ marketHashName: 'Item', provider: 'test', priceMinor, currency: 'EUR', originalPriceMinor: priceMinor, originalCurrency: 'EUR', fxRate: 1, observedAt: at, quality: 'live' });
describe('acquisition pricing', () => {
  it('prefers a quote within 24 hours', () => {
    const selected = selectAcquisitionQuote([quote('2026-01-01T12:00:00Z', 1000)], '2026-01-01T00:00:00Z');
    expect(selected).toMatchObject({ priceMinor: 1000, quality: 'historical' });
  });
  it('marks current-price fallback explicitly', () => {
    const selected = selectAcquisitionQuote([], '2020-01-01T00:00:00Z', quote('2026-01-01T00:00:00Z', 2000));
    expect(selected?.quality).toBe('estimated-current-fallback');
  });
});
