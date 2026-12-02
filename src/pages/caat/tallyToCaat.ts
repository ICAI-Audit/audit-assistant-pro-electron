// CAAT Tools - turns data fetched from Tally (the Ledger Analysis fetch, read-only) into an .xlsx file
// that is handed to the CAAT tool exactly like a browsed file. The file name carries the register name
// ("Day Book", "Sales Register", "Cash Book" ...) because the CAAT tool detects the data type from it.

import * as XLSX from "xlsx";
import { keyName } from "@/modules/ledger-analysis/importers";
import type { Dataset, DayBookLine, LedgerRow } from "@/modules/ledger-analysis/types";

export type CaatTallyView = "daybook" | "sales" | "purchase" | "cash" | "bank";

export const CAAT_TALLY_VIEWS: { value: CaatTallyView; label: string; title: string; hint: string }[] = [
  { value: "daybook", label: "Day Book - all vouchers (one row per ledger line)", title: "Day Book", hint: "Every voucher line with its ledger, group, debit and credit." },
  { value: "sales", label: "Sales register (one row per voucher)", title: "Sales Register", hint: "Vouchers whose type name contains \"Sales\" (custom types such as \"Sales GST\" included)." },
  { value: "purchase", label: "Purchase register (one row per voucher)", title: "Purchase Register", hint: "Vouchers whose type name contains \"Purchase\"; Reference is the supplier invoice number." },
  { value: "cash", label: "Cash book (lines of Cash-in-Hand ledgers)", title: "Cash Book", hint: "Receipts and payments of ledgers under Cash-in-Hand." },
  { value: "bank", label: "Bank book (lines of Bank Accounts / Bank OD ledgers)", title: "Bank Book", hint: "Receipts and payments of ledgers under Bank Accounts or Bank OD." },
];

/** ISO date -> Excel serial number (timezone-free). */
function excelDate(iso: string): number | string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function sheet(head: string[], rows: unknown[][], dateCols: number[], amountCols: number[]) {
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  for (let r = 1; r <= rows.length; r++) {
    for (const c of dateCols) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell && cell.t === "n") cell.z = "dd-mmm-yyyy"; }
    for (const c of amountCols) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell && cell.t === "n") cell.z = "#,##0.00"; }
  }
  return ws;
}

function byVoucher(lines: DayBookLine[]) {
  const m = new Map<string, DayBookLine[]>();
  for (const l of lines) { const a = m.get(l.voucherId); if (a) a.push(l); else m.set(l.voucherId, [l]); }
  return m;
}

/** Voucher amount: Tally's own figure when given, else the voucher's debit total. */
function voucherAmount(v: DayBookLine[]) {
  const t = v.find((l) => typeof l.voucherAmount === "number")?.voucherAmount;
  return r2(typeof t === "number" && t ? Math.abs(t) : v.reduce((s, l) => s + (l.amount > 0 ? l.amount : 0), 0));
}

const isCash = (l?: LedgerRow) => l?.reservedGroup === "Cash-in-Hand";
const isBank = (l?: LedgerRow) => l?.reservedGroup === "Bank Accounts" || l?.reservedGroup === "Bank OD A/c";

export interface CaatTallyFile { name: string; buf: ArrayBuffer; rows: number }

export function buildCaatWorkbook(ds: Dataset, view: CaatTallyView): CaatTallyFile {
  const L = new Map(ds.ledgers.map((l) => [keyName(l.name), l]));
  const led = (name: string) => L.get(keyName(name));
  const meta = CAAT_TALLY_VIEWS.find((v) => v.value === view)!;
  const wb = XLSX.utils.book_new();
  let rows: unknown[][] = [];
  let ws: XLSX.WorkSheet;

  if (view === "daybook") {
    rows = ds.lines.map((x) => {
      const l = led(x.ledger);
      return [excelDate(x.date), x.voucherType, x.voucherNo, x.reference, x.party, x.partyGstin || led(x.party)?.gstin || "",
        x.ledger, l?.parent || x.group, l?.primaryGroup || x.primaryGroup,
        x.amount > 0 ? r2(x.amount) : 0, x.amount < 0 ? r2(-x.amount) : 0, x.narration];
    });
    ws = sheet(["Date", "Voucher Type", "Voucher No.", "Reference", "Party", "Party GSTIN", "Ledger", "Under (group)", "Primary Group", "Debit", "Credit", "Narration"],
      rows, [0], [9, 10]);
  } else if (view === "sales" || view === "purchase") {
    const rx = view === "sales" ? /sales/i : /purchase/i;
    for (const v of byVoucher(ds.lines).values()) {
      const f = v[0];
      if (!rx.test(f.voucherType)) continue;
      const p = led(f.party);
      rows.push([excelDate(f.date), f.voucherType, f.voucherNo, f.reference, f.party, f.partyGstin || p?.gstin || "", p?.pan || "",
        voucherAmount(v), f.narration]);
    }
    const partyCol = view === "sales" ? "Customer" : "Supplier";
    const refCol = view === "sales" ? "Reference" : "Supplier Invoice No.";
    ws = sheet(["Date", "Voucher Type", "Voucher No.", refCol, partyCol, "GSTIN", "PAN", "Bill Amount", "Narration"], rows, [0], [7]);
  } else {
    const pick = view === "cash" ? isCash : isBank;
    const vouchers = byVoucher(ds.lines);
    for (const x of ds.lines) {
      const l = led(x.ledger);
      if (!pick(l) || !x.amount) continue;
      // Particulars: the party, else the other ledgers of the voucher (as Tally shows a cash / bank book).
      const others = (vouchers.get(x.voucherId) || []).filter((o) => keyName(o.ledger) !== keyName(x.ledger)).map((o) => o.ledger);
      const particulars = x.party && keyName(x.party) !== keyName(x.ledger) ? x.party : [...new Set(others)].join(", ");
      rows.push([excelDate(x.date), x.voucherType, x.voucherNo, x.reference, x.ledger, particulars,
        x.amount > 0 ? r2(x.amount) : 0, x.amount < 0 ? r2(-x.amount) : 0, x.narration]);
    }
    ws = sheet(["Date", "Voucher Type", "Voucher No.", "Reference", view === "cash" ? "Cash Ledger" : "Bank Ledger", "Particulars", "Receipt", "Payment", "Narration"],
      rows, [0], [6, 7]);
  }
  XLSX.utils.book_append_sheet(wb, ws, meta.title);

  // Ledger masters as a second sheet (not selected by default in the CAAT tool).
  const lRows = ds.ledgers.map((l) => [l.name, l.parent, l.primaryGroup, l.gstin, l.pan, r2(l.opening), r2(l.debit), r2(l.credit), r2(l.closing)]);
  XLSX.utils.book_append_sheet(wb, sheet(["Ledger", "Under (group)", "Primary Group", "GSTIN", "PAN", "Opening (Dr +)", "Debit", "Credit", "Closing (Dr +)"], lRows, [], [5, 6, 7, 8]), "Ledgers");

  const company = (ds.company || "Company").replace(/[^A-Za-z0-9]+/g, " ").trim().slice(0, 40) || "Company";
  const name = `Tally ${meta.title} - ${company} ${ds.from} to ${ds.to}.xlsx`;
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return { name, buf: out, rows: rows.length };
}
