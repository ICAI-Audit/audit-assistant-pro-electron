import { describe, expect, it } from 'vitest';
import { STATES_AND_UTS, isIndia, isKnownState, normalise } from './indiaStates';

describe('STATES_AND_UTS', () => {
  it('has exactly 28 States and 8 Union Territories without duplicates', () => {
    expect(STATES_AND_UTS).toHaveLength(36);
    expect(new Set(STATES_AND_UTS.map((r) => r.name)).size).toBe(36);
    expect(STATES_AND_UTS.filter((r) => r.group === 'States')).toHaveLength(28);
    expect(STATES_AND_UTS.filter((r) => r.group === 'Union Territories')).toHaveLength(8);
  });
  it('takes GST codes only from the existing map', () => {
    const code = (name: string) => STATES_AND_UTS.find((r) => r.name === name)?.gstCode;
    expect(code('Maharashtra')).toBe(27);
    expect(code('Jammu and Kashmir')).toBe(1);
    expect(code('Andhra Pradesh')).toBeUndefined();
    expect(code('Dadra and Nagar Haveli and Daman and Diu')).toBeUndefined();
  });
});

describe('normalise', () => {
  it.each([
    ['  tamil   nadu ', 'Tamil Nadu'], ['KARNATAKA', 'Karnataka'], ['Orissa', 'Odisha'], ['Uttaranchal', 'Uttarakhand'],
    ['Pondicherry', 'Puducherry'], ['NCT of Delhi', 'Delhi'], ['New Delhi', 'Delhi'], ['Delhi NCR', 'Delhi'],
    ['Jammu & Kashmir', 'Jammu and Kashmir'], ['J&K', 'Jammu and Kashmir'], ['J & K', 'Jammu and Kashmir'],
    ['Andaman & Nicobar', 'Andaman and Nicobar Islands'], ['Andaman & Nicobar Islands', 'Andaman and Nicobar Islands'],
    ['Dadra & Nagar Haveli', 'Dadra and Nagar Haveli and Daman and Diu'], ['Daman & Diu', 'Dadra and Nagar Haveli and Daman and Diu'],
    ['Daman and Diu', 'Dadra and Nagar Haveli and Daman and Diu'], ['Dadra and Nagar Haveli', 'Dadra and Nagar Haveli and Daman and Diu'],
    ['tn', 'Tamil Nadu'], ['MH', 'Maharashtra'], ['KA', 'Karnataka'], ['GJ', 'Gujarat'], ['Andhra Pradesh (New)', 'Andhra Pradesh'],
  ])('reads %j as %j', (input, expected) => {
    expect(normalise(input)).toBe(expected);
    expect(isKnownState(input)).toBe(true);
  });
  it('keeps what it does not recognise', () => {
    for (const text of ['Outside India', 'Bombay', 'Other Territory', 'Central Jurisdiction']) {
      expect(normalise(` ${text} `)).toBe(text);
      expect(isKnownState(text)).toBe(false);
    }
    expect(normalise(null)).toBe('');
    expect(isKnownState('')).toBe(false);
  });
  it('knows when the country is India', () => {
    expect([isIndia(''), isIndia('India'), isIndia(' INDIA '), isIndia('Nepal')]).toEqual([true, true, true, false]);
  });
});
