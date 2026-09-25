export interface Money { minor: number; currency: string }

export function money(minor: number, currency = 'EUR'): Money {
  if (!Number.isSafeInteger(minor)) throw new Error('Money must use integer minor units');
  return { minor, currency: currency.toUpperCase() };
}

export function addMoney(values: Money[]): Money {
  if (values.length === 0) return money(0);
  const currency = values[0]!.currency;
  if (values.some((value) => value.currency !== currency)) throw new Error('Cannot add different currencies');
  return money(values.reduce((sum, value) => sum + value.minor, 0), currency);
}

export function convertMinor(minor: number, rate: number): number {
  return Math.round(minor * rate);
}

export function allocateProportionally(totalMinor: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const positive = weights.map((weight) => Math.max(0, weight));
  const sum = positive.reduce((value, weight) => value + weight, 0);
  const effective = sum === 0 ? positive.map(() => 1) : positive;
  const divisor = sum === 0 ? effective.length : sum;
  const result = effective.map((weight) => Math.floor((totalMinor * weight) / divisor));
  let remainder = totalMinor - result.reduce((value, part) => value + part, 0);
  for (let index = 0; remainder > 0; index = (index + 1) % result.length) {
    result[index]! += 1;
    remainder -= 1;
  }
  return result;
}

export function fifoConsume<T extends { quantity: number; unitCostMinor: number }>(lots: T[], quantity: number) {
  if (quantity < 0) throw new Error('Quantity must be non-negative');
  let remaining = quantity;
  let costMinor = 0;
  const consumed: Array<{ index: number; quantity: number }> = [];
  for (let index = 0; index < lots.length && remaining > 0; index += 1) {
    const take = Math.min(lots[index]!.quantity, remaining);
    if (take > 0) {
      consumed.push({ index, quantity: take });
      costMinor += take * lots[index]!.unitCostMinor;
      remaining -= take;
    }
  }
  if (remaining > 0) throw new Error('Insufficient lot quantity');
  return { costMinor, consumed };
}
