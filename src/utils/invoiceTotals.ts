/** Rupees ("1234.5") to whole paise, without floating point. Anything unreadable is 0. */
export function toPaise(value: string | number | null | undefined): number {
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(String(value ?? '').trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : 0;
}

type Figure = string | number;

/** Same sum as the server's: tax on the amount after discount, rounded half up; charges untaxed. */
export function invoiceTotals(f: { amount: Figure; discount: Figure; taxPercentage: Figure; otherCharges: Figure }) {
  const taxable = toPaise(f.amount) - toPaise(f.discount);
  // toPaise of a percentage is hundredths of a percent. BigInt: the product can pass 2^53.
  const taxAmount = taxable > 0 ? Number((BigInt(taxable) * BigInt(toPaise(f.taxPercentage)) + 5000n) / 10000n) : 0;
  return { taxAmount, totalAmount: taxable + taxAmount + toPaise(f.otherCharges) };
}
