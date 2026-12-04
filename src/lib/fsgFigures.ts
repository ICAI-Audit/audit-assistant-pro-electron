// T-132: figures taken from Financial Statement Review (FSG) by other screens.

export type FsgFigureKey =
  | 'turnover' | 'profitBeforeTax' | 'netProfit' | 'totalAssets' | 'netWorth'
  | 'paidUpCapital' | 'reserves' | 'borrowings' | 'bankBorrowings';

export type FsgYear = 'current' | 'previous';

export interface FsgYearFigures {
  yearLabel: string;
  /** e.g. "Trial Balance version 3" */
  source: string;
  figures: Record<FsgFigureKey, number | null>;
  warnings: string[];
}

export interface FsgFigures {
  current: FsgYearFigures | null;
  previous: FsgYearFigures | null;
}

/** Where a box's figure came from; kept with the screen's own saved data. */
export interface FsgSource {
  key: FsgFigureKey;
  year: FsgYear;
  yearLabel: string;
  source: string;
  amount: number;
}

export type FsgSources = Record<string, FsgSource>;

export const fsgSourceOf = (key: FsgFigureKey, year: FsgYear, data: FsgYearFigures): FsgSource => ({
  key, year, yearLabel: data.yearLabel, source: data.source, amount: data.figures[key] ?? 0,
});

export const formatRupees = (amount: number) =>
  `${amount < 0 ? '-' : ''}₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Text with commas to a number; "12,34,567" is 1234567 (parseFloat would stop at the comma). */
export const amountFromText = (value: unknown): number => {
  const parsed = Number(String(value ?? '').replace(/,/g, '').trim() || 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Amount in the unit of the screen (1 for rupees, 100000 for lakhs, ...). */
export const inUnit = (amount: number, unit: number) => Math.round((amount / unit) * 100) / 100;
