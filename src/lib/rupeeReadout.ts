/** Non-finite input reads as zero. Negatives keep the sign before the symbol. */
export function rupeeReadout(value: number): { rupees: string; crore: string } {
  const safe = Number.isFinite(value) ? value : 0;
  const whole = Math.round(safe) || 0; // turns -0 into 0
  const rupees = `${whole < 0 ? '-' : ''}₹${Math.abs(whole).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  const crore = `${Number((safe / 10000000).toFixed(2)) || 0} crore`;
  return { rupees, crore };
}
