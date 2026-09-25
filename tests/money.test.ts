import { describe, expect, it } from 'vitest';
import { addMoney, allocateProportionally, convertMinor, fifoConsume, money } from '@/core/money';

describe('money domain', () => {
  it('keeps all monetary values in integer minor units', () => {
    expect(addMoney([money(120), money(80)])).toEqual({ minor: 200, currency: 'EUR' });
    expect(convertMinor(999, 0.92)).toBe(919);
    expect(() => money(1.2)).toThrow(/integer/);
    expect(() => addMoney([money(1, 'EUR'), money(1, 'USD')])).toThrow(/different currencies/);
  });

  it('allocates a trade basis exactly without losing rounding cents', () => {
    const allocation = allocateProportionally(10_001, [60, 30, 10]);
    expect(allocation).toEqual([6001, 3000, 1000]);
    expect(allocation.reduce((sum, value) => sum + value, 0)).toBe(10_001);
  });

  it('consumes fungible lots in FIFO order', () => {
    const result = fifoConsume([{ quantity: 2, unitCostMinor: 100 }, { quantity: 5, unitCostMinor: 150 }], 4);
    expect(result.costMinor).toBe(500);
    expect(result.consumed).toEqual([{ index: 0, quantity: 2 }, { index: 1, quantity: 2 }]);
  });
});
