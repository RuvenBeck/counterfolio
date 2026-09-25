import { describe, expect, it } from 'vitest';
import { parseInventoryHistory, parseMarketHistory } from '@/main/connectors/privateSteam';

describe('private Steam history parsers', () => {
  it('parses market rows idempotently', () => {
    const rows = parseMarketHistory(`<div id="listing-42" class="market_recent_listing_row"><span class="market_listing_item_name">AK-47 | Redline</span><span class="market_listing_listed_date">Aug 10, 2026</span><span class="market_listing_price">12,34€</span>Purchased</div>`);
    expect(rows[0]).toMatchObject({ sourceKey: 'steam-market:listing-42', type: 'market_purchase', title: 'AK-47 | Redline', amountMinor: 1234, currency: 'EUR' });
  });
  it('classifies storage-independent inventory events', () => {
    const rows = parseInventoryHistory(`<div id="history-1" class="tradehistoryrow"><div class="tradehistory_date">Aug 10, 2026</div><span class="history_item_name">M4A1-S | Printstream</span>Unlocked container</div>`);
    expect(rows[0]).toMatchObject({ sourceKey: 'steam-inventory:history-1', type: 'case_opening' });
  });
});
