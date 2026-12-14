const amountFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatAmount(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError('Amount must be a finite number.');
  return amountFormatter.format(value);
}

export function formatCurrency(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError('Amount must be a finite number.');
  return `${value < 0 ? '-' : ''}₹${formatAmount(Math.abs(value))}`;
}

export function formatAmountInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const amount = Number(trimmed.replace(/,/g, ''));
  return Number.isFinite(amount) ? amount.toFixed(2) : trimmed;
}
