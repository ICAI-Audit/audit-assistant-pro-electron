import { describe, expect, it } from 'vitest';
import { rupeeReadout } from './rupeeReadout';

describe('rupeeReadout', () => {
  it('groups rupees the Indian way and shows crore', () => {
    expect(rupeeReadout(50000000)).toEqual({ rupees: '₹5,00,00,000', crore: '5 crore' });
    expect(rupeeReadout(25000000).crore).toBe('2.5 crore');
    expect(rupeeReadout(0)).toEqual({ rupees: '₹0', crore: '0 crore' });
    expect(rupeeReadout(1234567).crore).toBe('0.12 crore');
  });
  it('reads sensibly for negatives, tiny and non-finite values', () => {
    expect(rupeeReadout(-0.4)).toEqual({ rupees: '₹0', crore: '0 crore' });
    expect(rupeeReadout(-500000)).toEqual({ rupees: '-₹5,00,000', crore: '-0.05 crore' });
    expect(rupeeReadout(NaN)).toEqual({ rupees: '₹0', crore: '0 crore' });
  });
});
