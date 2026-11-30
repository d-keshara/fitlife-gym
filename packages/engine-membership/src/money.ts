import type { Cents } from './types.ts';

export const rupees = (lkr: number): Cents => Math.round(lkr * 100);

export function formatLKR(cents: Cents, { symbol = true } = {}): string {
  const value = (cents / 100).toLocaleString('en-LK', {
    minimumFractionDigits: cents % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return symbol ? `LKR ${value}` : value;
}

/** Rounds up to the next multiple of `step` (e.g. half cards to the next LKR 50). */
export const roundUp = (cents: Cents, step: Cents): Cents =>
  step > 0 ? Math.ceil(cents / step) * step : cents;
