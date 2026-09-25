import { describe, expect, it } from 'vitest';
import { parseInventoryHistory, parseMarketHistory, parseLocalizedMoney, parseSteamDate } from '@/main/connectors/privateSteam';

describe('private Steam history parsers', () => {
  it('parses market rows idempotently', () => {
    const { events, skipped } = parseMarketHistory(`<div id="listing-42" class="market_recent_listing_row"><span class="market_listing_item_name">AK-47 | Redline</span><span class="market_listing_listed_date">Aug 10, 2026</span><span class="market_listing_price">12,34€</span>Purchased</div>`);
    expect(skipped).toBe(0);
    expect(events[0]).toMatchObject({ sourceKey: 'steam-market:listing-42', type: 'market_purchase', title: 'AK-47 | Redline', amountMinor: 1234, currency: 'EUR' });
  });
  it('classifies storage-independent inventory events', () => {
    const { events, skipped } = parseInventoryHistory(`<div id="history-1" class="tradehistoryrow"><div class="tradehistory_date">Aug 10, 2026</div><span class="history_item_name">M4A1-S | Printstream</span>Unlocked container</div>`);
    expect(skipped).toBe(0);
    expect(events[0]).toMatchObject({ sourceKey: 'steam-inventory:history-1', type: 'case_opening' });
  });
});

describe('parseLocalizedMoney', () => {
  it('treats a group of three trailing digits as a thousands separator, not a fraction', () => {
    // The regression this guards: "1.234" used to parse as EUR 1.23, and because the ledger is
    // append-only under a UNIQUE source_key the error could never be corrected.
    expect(parseLocalizedMoney('1.234€')).toBe(123_400);
    expect(parseLocalizedMoney('12,345$')).toBe(1_234_500);
    expect(parseLocalizedMoney('1.234.567€')).toBe(123_456_700);
  });
  it('still reads genuine two-decimal amounts', () => {
    expect(parseLocalizedMoney('12,34€')).toBe(1234);
    expect(parseLocalizedMoney('12.34$')).toBe(1234);
    expect(parseLocalizedMoney('0,45€')).toBe(45);
  });
  it('handles fully qualified European and Anglo amounts', () => {
    expect(parseLocalizedMoney('1.234,56€')).toBe(123_456);
    expect(parseLocalizedMoney('1,234.56$')).toBe(123_456);
  });
  it('reads a bare integer as a major-unit amount', () => {
    expect(parseLocalizedMoney('1234')).toBe(123_400);
  });
  it('returns zero when there is no number at all', () => {
    expect(parseLocalizedMoney('no price')).toBe(0);
    expect(parseLocalizedMoney('')).toBe(0);
  });
});

describe('parseSteamDate', () => {
  it('accepts the shapes Steam renders', () => {
    // Steam omits the time, so the result is local midnight. Asserted against a locally
    // constructed date to keep the test independent of the machine's timezone.
    const localMidnight = new Date(2026, 7, 10).toISOString();
    expect(parseSteamDate('Aug 10, 2026')).toBe(localMidnight);
    expect(parseSteamDate('10 Aug 2026')).toBe(localMidnight);
  });
  it('returns null rather than fabricating a timestamp', () => {
    // Previously an unparsable date became `now()`, which was written into the immutable
    // ledger and permanently blocked the real event via the UNIQUE source_key.
    expect(parseSteamDate('not a date')).toBeNull();
    expect(parseSteamDate('')).toBeNull();
  });
});

describe('history rows with unreadable dates', () => {
  it('drops the row and counts it instead of inventing a timestamp', () => {
    const { events, skipped } = parseMarketHistory(
      `<div id="bad" class="market_recent_listing_row"><span class="market_listing_item_name">AK-47 | Redline</span><span class="market_listing_listed_date">sometime</span><span class="market_listing_price">12,34€</span>Purchased</div>`);
    expect(events).toHaveLength(0);
    expect(skipped).toBe(1);
  });
});
