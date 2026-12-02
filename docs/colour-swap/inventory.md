# Colour swap inventory (crimson to blue)

Read from `HEAD` (727bcfd) on 1 December 2026, over `src`, `public`, `electron`, `sqlite`, `scripts`, `build`, `index.html`, `tailwind.config.ts` and `installer.nsh`. Search terms (case-insensitive): 9f1239, rgb/rgba(159,18,57), hsl(341, the HSL triplet `343 80%`, rose-, crimson, maroon, wine, b4143f, be123c, 4a0b22, 881337, fff1f2, ffe4e6, fff5f7, fecdd3, fda4af, e11d48. The Typography class `prose-*` matches "rose-" by accident and is ignored.

## Hits

| File:line | Role | Decision | Text |
| --- | --- | --- | --- |
| `src/components/layout/AppSidebar.tsx:206` | brand | CHANGE | `<div className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r bg-[#9f1239` |
| `src/components/vera/layout.tsx:4` | comment | CHANGE (wording) | `* The matching tokens (crimson primary, 36px controls) are scoped by .vera-page in index` |
| `src/index.css:317` | comment | CHANGE (wording) | `/* Redesigned workflow pages (src/components/vera): crimson primary and 36px controls. The` |
| `src/index.css:321` | brand | CHANGE | `--primary: 343 80% 35%;` |
| `src/index.css:322` | brand | CHANGE | `--ring: 343 80% 35%;` |
| `src/modules/fsg/components/Layout/TopBar.jsx:37` | brand/tint/border | CHANGE | `isActive ? 'border-rose-300 bg-rose-50 text-rose-900' : 'border-slate-200 text-slate-700 h` |
| `src/modules/fsg/components/Layout/TopBar.jsx:75` | focus | CHANGE | `className="p-1.5 rounded text-slate-600 hover:bg-slate-100 transition focus-visible:outlin` |
| `src/modules/fsg/components/Layout/TopBar.jsx:89` | focus | CHANGE | `className="p-1.5 rounded text-slate-600 hover:bg-slate-100 transition focus-visible:outlin` |
| `src/modules/fsg/components/Layout/TopBar.jsx:124` | focus | CHANGE | `className="p-1.5 rounded text-slate-600 hover:bg-slate-100 transition focus-visible:outlin` |
| `src/modules/fsg/components/MappedTBWithRemarks/index.jsx:153` | focus | CHANGE | `className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm w-56 focus:ring-2 focus:` |
| `src/modules/fsg/components/MappedTBWithRemarks/index.jsx:155` | focus | CHANGE | `{quickFilter && <button onClick={() => setQuickFilter('')} aria-label="Clear mapped trial ` |
| `src/modules/fsg/components/Master/AuditorManageModal.jsx:147` | focus | CHANGE | `<button onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-slate-90` |
| `src/modules/fsg/components/Master/SignatoryManageModal.jsx:139` | focus | CHANGE | `<button onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-slate-90` |
| `src/modules/fsg/components/Stock/StockPage.jsx:202` | focus | CHANGE | `className="w-full border border-slate-300 rounded-md px-2 py-1 text-sm text-right tabular-` |
| `src/modules/fsg/components/TrialBalance/ActualTBTable.jsx:177` | focus | CHANGE | `className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-300` |
| `src/modules/fsg/components/TrialBalance/ActualTBTable.jsx:197` | focus | CHANGE | `className="text-red-600 hover:text-red-800 text-sm rounded focus-visible:outline focus-vis` |
| `src/modules/fsg/components/TrialBalance/ActualTBTable.jsx:251` | focus | CHANGE | `className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm w-56 focus:ring-2 focus:` |
| `src/modules/fsg/components/TrialBalance/ActualTBTable.jsx:254` | focus | CHANGE | `<button onClick={() => setQuickFilter('')} aria-label="Clear trial balance search" classNa` |
| `src/modules/fsg/components/TrialBalance/UploadTB.jsx:123` | focus | CHANGE | `<button onClick={onCancel} aria-label="Close" className="text-slate-500 hover:text-slate-9` |
| `src/modules/fsg/components/TrialBalance/UploadTB.jsx:128` | focus | CHANGE | `className="fsg-format-simple w-full text-left border border-slate-200 rounded-xl p-4 hover` |
| `src/modules/fsg/components/TrialBalance/UploadTB.jsx:139` | focus | CHANGE | `className="w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 ` |
| `src/modules/fsg/components/TrialBalance/UploadTB.jsx:150` | focus | CHANGE | `className="w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 ` |
| `src/modules/fsg/components/TrialBalance/UploadTB.jsx:160` | focus | CHANGE | `className="w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 ` |
| `src/modules/fsg/components/TrialBalance/UploadTB.jsx:171` | focus | CHANGE | `className="w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 ` |
| `src/modules/fsg/components/TrialBalance/UploadTB.jsx:182` | focus | CHANGE | `className="w-full text-left border border-emerald-300 bg-emerald-50 rounded-xl p-4 hover:b` |
| `src/modules/fsg/components/TrialBalance/UploadTB.jsx:195` | focus | CHANGE | `<button onClick={onCancel} className="px-3 py-2 border border-slate-300 bg-white text-slat` |
| `src/modules/fsg/fsg.css:155` | brand | CHANGE | `border-bottom: 3px solid #9f1239;` |
| `src/modules/fsg/fsg.css:156` | tint | CHANGE | `background: #fff1f2;` |
| `src/modules/fsg/fsg.css:157` | brand | CHANGE | `color: #881337;` |
| `src/modules/fsg/fsr-theme.css:6` | comment | CHANGE (wording) | `* Design rules (docs/ui-refresh): calm neutral slate surfaces; one crimson accent used onl` |
| `src/modules/fsg/fsr-theme.css:13` | comment | CHANGE (wording) | `* (crimson); a button that must keep its own colours (for example the status pills) carrie` |
| `src/modules/fsg/fsr-theme.css:18` | brand | CHANGE | `--fsr-accent: #9f1239;` |
| `src/modules/fsg/fsr-theme.css:19` | brand (pressed shade) | CHANGE | `--fsr-accent-hover: #881337;` |
| `src/modules/fsg/fsr-theme.css:20` | tint | CHANGE | `--fsr-accent-soft: #fff1f2;` |
| `src/modules/fsg/fsr-theme.css:687` | comment | CHANGE (wording) | `that is the same semantic, so it takes the one crimson accent whatever colour theme is sel` |
| `src/pages/ComplianceApplicability.tsx:18` | tint | CHANGE | `rose: "bg-rose-50 text-[#9f1239]",` |
| `src/pages/ComplianceApplicability.tsx:69` | brand | CHANGE | `<span className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg border bo` |
| `src/pages/ComplianceApplicability.tsx:575` | brand | CHANGE | `<Button className="h-9 px-5 bg-[#9f1239] text-white hover:bg-[#881337]" onClick={evaluateC` |
| `src/pages/ComplianceApplicability.tsx:702` | semantic-danger ("No" outcome chip) | KEEP-DANGER | `? "bg-rose-50 text-rose-700 border-rose-200"` |
| `src/pages/Materiality.tsx:771` | brand | CHANGE | `inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition ${act` |
| `src/pages/Materiality.tsx:809` | brand | CHANGE | `className="h-9 gap-2 bg-[#9f1239] text-white hover:bg-[#881337]"` |
| `src/pages/Materiality.tsx:921` | tint | CHANGE | `<span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 tex` |
| `src/pages/Materiality.tsx:967` | brand | CHANGE | `className="h-10 w-full gap-2 bg-[#9f1239] text-white hover:bg-[#881337]"` |

### Generic hue selectors in `fsr-theme.css` (33 lines) - KEEP

These `.bg-rose-*`, `.border-rose-*` and `.text-rose-*` lines are entries in lists that remap *any* hue utility on a Financial Statement Review button to a role (neutral or dark ink). They hold no colour value. Lines: 107, 108, 109, 195, 196, 197, 198, 199, 200, 283, 284, 285, 286, 287, 378, 379, 380, 381, 382, 383, 438, 439, 440, 514, 515, 516, 517, 518, 597, 598, 599, 600, 601.

## Broad terms (brand, primary, accent)

- `--primary` / `--ring` in `src/index.css` are `215 70% 45%` = **#2265C3**, the existing application blue (buttons such as Sign In and Save, links, sidebar logo tile, login logo tile, CAAT Tools charts). The only crimson override of these was `.vera-page` (`343 80% 35%`), listed above.
- `--accent` / `--sidebar-accent` are blue-grey: not changed.
- `--color-primary*` in `src/modules/fsg/fsg.css` are the user-selectable Financial Statement Review colour themes. Blue, amber and green are not crimson. **ASK-ME:** the "Soft Pink" theme (`fsg.css` lines 72-89, swatch `TopBar.jsx` #9d174d) is a pink the user can choose, not the brand colour: left unchanged.

## Logos, icons, window colours

- Sidebar and login logo tiles are `bg-primary` (already #2265C3) with a lucide icon (`currentColor`): nothing to recolour.
- `build/icon.png`, `build/icon.ico`, `public/favicon.ico`, `public/icon-512.png` are the ICAI emblem (blue, gold, orange, green). **No PNG/ICO uses crimson.**
- `electron/` has no crimson window or splash colour.

## Reds that are not crimson (semantic, not changed)

`--destructive` (#DC2626 family), `--danger-soft`/`--danger-ink`, `--risk-high`, `--fsr-danger` (#b91c1c), the `.row-unmapped` stripe, `red-*` utilities on delete, reject, unlock/overwrite confirmations, errors, redaction marks, overdue/failed/high-risk chips and required asterisks. **KEEP-DANGER.**

- **ASK-ME:** the red bordered build notice (`BuildInfoLabel.tsx` non-compact, used only on the sign-in page) is an attention box, not the brand colour. WS2 replaces it on the sign-in page with the glass pill.

## Exports - not changed

No crimson value was found in PDF, Word or Excel generators or report templates (`electron/fsg/services`, `src/services`, `src/modules/fsg/components/GenerateFinancials`, `public/fsg`). Nothing in exports was changed.
