import type { PriceQuality } from '@/shared/types';

export interface PriceRequest { marketHashNames: string[]; currency: string; at?: string }
export interface PriceQuoteResult {
  marketHashName: string; provider: string; priceMinor: number; currency: string; originalPriceMinor: number;
  originalCurrency: string; fxRate: number; observedAt: string; quality: PriceQuality; metadata?: Record<string, unknown>;
}
export interface PriceProvider {
  id: string;
  capabilities: { current: boolean; historical: boolean; instancePricing: boolean };
  getCurrentQuotes(request: PriceRequest): Promise<PriceQuoteResult[]>;
  getHistoricalQuotes(request: PriceRequest): Promise<PriceQuoteResult[]>;
}

export function selectAcquisitionQuote(quotes: PriceQuoteResult[], acquiredAt: string, current?: PriceQuoteResult) {
  const acquired = Date.parse(acquiredAt);
  const sorted = quotes
    .map((quote) => ({ quote, distance: Math.abs(Date.parse(quote.observedAt) - acquired) }))
    .sort((a, b) => a.distance - b.distance);
  const oneDay = 86_400_000;
  const withinDay = sorted.find((candidate) => candidate.distance <= oneDay);
  if (withinDay) return { ...withinDay.quote, quality: 'historical' as const };
  const withinWeek = sorted.find((candidate) => candidate.distance <= oneDay * 7);
  if (withinWeek) return { ...withinWeek.quote, quality: 'historical' as const };
  if (current) return { ...current, quality: 'estimated-current-fallback' as const };
  return undefined;
}
