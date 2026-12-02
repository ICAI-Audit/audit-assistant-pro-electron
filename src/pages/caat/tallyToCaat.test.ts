import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildDataset } from "@/modules/ledger-analysis/importers";
import type { DayBookLine } from "@/modules/ledger-analysis/types";
import { buildCaatWorkbook } from "./tallyToCaat";

const line = (voucherId: string, voucherType: string, ledger: string, amount: number, party = ""): DayBookLine => ({
  voucherId, date: "2025-05-10", voucherType, voucherNo: voucherId, reference: `REF-${voucherId}`, party, ledger, amount,
  narration: "test", partyGstin: "", group: "", primaryGroup: "",
});

const ds = buildDataset({
  company: "Synthetic Co",
  from: "2025-04-01",
  to: "2026-03-31",
  ledgers: [
    { name: "Cash", parent: "Cash-in-Hand", opening: 0, closing: 0, debit: 0, credit: 0, hasBalances: true },
    { name: "HDFC Bank", parent: "Bank Accounts", opening: 0, closing: 0, debit: 0, credit: 0, hasBalances: true },
    { name: "Sales", parent: "Sales Accounts", opening: 0, closing: 0, debit: 0, credit: 0, hasBalances: true },
    { name: "Purchases", parent: "Purchase Accounts", opening: 0, closing: 0, debit: 0, credit: 0, hasBalances: true },
    { name: "ABC Traders", parent: "Sundry Debtors", opening: 0, closing: 0, debit: 0, credit: 0, hasBalances: true },
    { name: "XYZ Supplies", parent: "Sundry Creditors", opening: 0, closing: 0, debit: 0, credit: 0, hasBalances: true },
  ],
  groups: [],
  lines: [
    line("1", "Sales GST", "ABC Traders", 1180, "ABC Traders"),
    line("1", "Sales GST", "Sales", -1180, "ABC Traders"),
    line("2", "Purchase", "Purchases", 500, "XYZ Supplies"),
    line("2", "Purchase", "XYZ Supplies", -500, "XYZ Supplies"),
    line("3", "Receipt", "Cash", 1000, "ABC Traders"),
    line("3", "Receipt", "ABC Traders", -1000, "ABC Traders"),
    line("4", "Payment", "XYZ Supplies", 200, "XYZ Supplies"),
    line("4", "Payment", "HDFC Bank", -200, "XYZ Supplies"),
  ],
  sources: ["test"],
  warnings: [],
});

const firstSheet = (buf: ArrayBuffer) => {
  const wb = XLSX.read(buf, { type: "array" });
  return { names: wb.SheetNames, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 }) };
};

describe("buildCaatWorkbook", () => {
  it("writes every day book line with debit and credit", () => {
    const f = buildCaatWorkbook(ds, "daybook");
    const { names, rows } = firstSheet(f.buf);
    expect(f.name).toMatch(/^Tally Day Book - Synthetic Co 2025-04-01 to 2026-03-31\.xlsx$/);
    expect(names).toEqual(["Day Book", "Ledgers"]);
    expect(f.rows).toBe(8);
    const head = rows[0] as string[];
    const dr = head.indexOf("Debit"), cr = head.indexOf("Credit");
    const body = rows.slice(1) as number[][];
    expect(body.reduce((s, r) => s + (r[dr] || 0), 0)).toBe(2880);
    expect(body.reduce((s, r) => s + (r[cr] || 0), 0)).toBe(2880);
  });

  it("builds voucher-level sales and purchase registers", () => {
    const s = buildCaatWorkbook(ds, "sales");
    expect(s.rows).toBe(1);
    expect(firstSheet(s.buf).rows[1]).toContain(1180);
    const p = buildCaatWorkbook(ds, "purchase");
    expect(p.rows).toBe(1);
    expect(firstSheet(p.buf).rows[0]).toContain("Supplier Invoice No.");
  });

  it("builds cash and bank books from the cash and bank ledgers", () => {
    const c = firstSheet(buildCaatWorkbook(ds, "cash").buf).rows;
    expect(c.length).toBe(2);
    expect(c[1]).toEqual(expect.arrayContaining(["Cash", "ABC Traders", 1000, 0]));
    const b = firstSheet(buildCaatWorkbook(ds, "bank").buf).rows;
    expect(b.length).toBe(2);
    expect(b[1]).toEqual(expect.arrayContaining(["HDFC Bank", "XYZ Supplies", 0, 200]));
  });
});
