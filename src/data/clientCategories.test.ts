import { describe, expect, it } from 'vitest';
import { formatClientCategory, parseClientCategory, validateClientCategory } from './clientCategories';

describe('client category', () => {
  it('saves ticked categories in list order', () => {
    expect(formatClientCategory({ categories: ['Service Provider', 'Manufacturer'], others: false, othersText: '' }))
      .toBe('Manufacturer, Service Provider');
  });

  it('saves Others with the specified text', () => {
    expect(formatClientCategory({ categories: ['Trader'], others: true, othersText: ' Hotel ' }))
      .toBe('Trader, Others: Hotel');
  });

  it('reads back what it saves', () => {
    const value = 'Manufacturer, Trader, Others: Hotel';
    expect(formatClientCategory(parseClientCategory(value))).toBe(value);
  });

  it('reads an older free-text industry as Others', () => {
    expect(parseClientCategory('Manufacturing')).toEqual({ categories: [], others: true, othersText: 'Manufacturing' });
    expect(parseClientCategory('trader, Pharma')).toEqual({ categories: ['Trader'], others: true, othersText: 'Pharma' });
  });

  it('reads an empty value as nothing ticked', () => {
    expect(parseClientCategory(null)).toEqual({ categories: [], others: false, othersText: '' });
  });

  it('requires a category only where asked, and always the Others text', () => {
    const none = { categories: [], others: false, othersText: '' };
    expect(validateClientCategory(none, true)).toBe('Category is required');
    expect(validateClientCategory(none, false)).toBeNull();
    expect(validateClientCategory({ categories: [], others: true, othersText: ' ' }, false))
      .toBe('Please specify the Others category');
  });
});
