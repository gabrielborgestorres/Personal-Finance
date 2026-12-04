import type { Money } from '../api';

/** Parses a decimal-string money value; NaN when it cannot be parsed. */
export function toNumber(value: Money | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return Number.NaN;
  return typeof value === 'number' ? value : Number(value);
}

/** Brazilian grouping and decimal separators. */
const AMOUNT = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COUNT = new Intl.NumberFormat('pt-BR');

/** A whole-number count with thousands grouping: `formatCount(12345)` -> `12.345`. */
export function formatCount(n: number): string {
  return COUNT.format(n);
}

/**
 * Formats money for display: `formatMoney("-12.34", "£")` -> `-£ 12,34`,
 * `formatMoney("1234.5", "£")` -> `£ 1.234,50`. Non-numeric input renders as an em dash.
 */
export function formatMoney(value: Money | number | null | undefined, symbol: string): string {
  const n = toNumber(value);
  if (!Number.isFinite(n)) return '—';
  const rounded = Math.round(Math.abs(n) * 100) / 100;
  const negative = n < 0 && rounded !== 0;
  return `${negative ? '-' : ''}${symbol ? `${symbol}\u00a0` : ''}${AMOUNT.format(rounded)}`;
}

/** Like formatMoney but with an explicit leading `+` for positive values. */
export function formatSignedMoney(value: Money | number | null | undefined, symbol: string): string {
  const n = toNumber(value);
  if (!Number.isFinite(n)) return '—';
  const formatted = formatMoney(n, symbol);
  return n > 0 ? `+${formatted}` : formatted;
}

/** Tailwind text colour for a money value by sign (status tokens, never a series colour). */
export function moneyTone(value: Money | number | null | undefined): string {
  const n = toNumber(value);
  if (!Number.isFinite(n) || n === 0) return 'text-ink-2';
  return n < 0 ? 'text-critical-ink' : 'text-good-ink';
}

/** Converts a typed amount to the canonical decimal string used by the API. */
export function normaliseAmountInput(raw: string, strict = false): string | null {
  const cleaned = raw.trim().replace(/(?:R\$|US\$|[£€$]|\s)/g, '');
  let canonical = cleaned;
  if (/^-?\d{1,3}(?:\.\d{3})+,\d+$/.test(cleaned)) {
    canonical = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(?:,\d{3})+\.\d+$/.test(cleaned)) {
    canonical = cleaned.replace(/,/g, '');
  } else if (!strict && /^-?\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
    canonical = cleaned.replace(/,/g, '');
  } else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
    canonical = cleaned.replace(/\./g, '');
  } else {
    canonical = cleaned.replace(',', '.');
  }

  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(canonical)) return null;
  if (strict && /\.\d{3,}$/.test(canonical)) return null;
  const n = Number(canonical);
  if (!Number.isFinite(n)) return null;
  return (Math.round(n * 100) / 100).toFixed(2);
}
