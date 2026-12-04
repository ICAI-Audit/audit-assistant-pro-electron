# Colour swap summary: crimson #9F1239 to blue #2265C3 (T-113)

Visual change only: no logic, IPC, data, export or text change (two code comments reworded). Inventory: [inventory.md](inventory.md). Screenshots: [screenshots/](screenshots/) (`before/` and `after/`, 1536x864 and 1280x720, synthetic data).

## Existing blue reused

`--primary` / `--ring` = `215 70% 45%`, which is exactly **#2265C3**. No new blue was introduced for the primary colour.

## Tokens (`src/index.css`, mapped in `tailwind.config.ts`)

| Token | Value | Use |
| --- | --- | --- |
| `--brand` | #2265C3 | brand, primary action, focus |
| `--brand-hover` | #1B54A3 | hover and darker shade |
| `--brand-pressed` | #164585 | pressed and deepest shade |
| `--brand-tint` | #EAF1FB | selected rows, active tab, icon tiles |
| `--brand-tint-strong` | #DCE8F8 | stronger tint |
| `--brand-border` | #BFD4F2 | tint border |
| `--brand-on-dark` | #9DBDEB | light accent on navy |
| `--brand-ring` | rgba(34,101,195,.35) | glow and shadow |
| `--danger` | #DC2626 | danger |
| `--danger-tint` | #FEF2F2 | danger tile |
| `--danger-border` | #FECACA | danger border |

Tailwind: `bg-brand`, `text-brand`, `bg-brand-tint`, `border-brand-border`, `bg-danger`, `bg-danger-tint`, `border-danger-border`. The existing `danger-soft` / `danger-ink` are unchanged. The AG Grid selected-row colour (`fsr-theme.css`) follows `--brand-tint` through `--fsr-accent-soft`.

## What changed

- Redesigned workflow pages: the crimson `.vera-page` override of `--primary` / `--ring` is removed, so they use the application blue.
- Sidebar active indicator, Financial Statement Review accent, active tab, Auditee button, focus rings, Compliance Applicability and Materiality buttons, segmented control and icon tiles.
- `#881337` follows the stated map to `--brand-pressed` (it served as the hover shade in these places).

## Remaining red (all intentional)

- Errors, validation messages and borders, required asterisks (`--destructive`).
- Delete, remove, reject, clear saved email, unlock/overwrite confirmations.
- Negative chips: overdue, failed, high risk, over materiality; the "No" outcome chip in Compliance Applicability (`rose-50` / `rose-700`).
- Redaction marks in PDF Tools; unmapped-row stripe.
- The user-selectable "Soft Pink" theme (ASK-ME).

No `#9F1239`, `rgba(159,18,57,…)` or `hsl(343 80% 35%)` remains in `src`, `public`, `electron`, `index.html` or `tailwind.config.ts`. Exports contained none and were not changed.

## Contrast (WCAG 2.1)

| Pair | Ratio | AA |
| --- | --- | --- |
| white on #2265C3 | 5.65 | pass |
| white on #1B54A3 | 7.39 | pass |
| white on #164585 | 9.44 | pass |
| #2265C3 on white | 5.65 | pass |
| #2265C3 on #EAF1FB | 4.97 | pass |
| #164585 on #EAF1FB | 8.31 | pass |
| #2265C3 on #DCE8F8 | 4.56 | pass |
| #2265C3 indicator on sidebar #0F1E3D | 2.92 | just under the 3:1 non-text guide; the active item also has a lighter background and bold white text. Owner may prefer `--brand-on-dark` (8.57) |

Selected and active states keep a fill plus an underline or bar, so they remain distinct from hover (slate) and from links; no link styling needed to change.

## Checks

Run on 1 December 2026, after the colour change and before the later workstreams.

| Check | Result |
| --- | --- |
| `npm run test:fsg` | 438/438 passed |
| `npm run test:fsg-ui` | 222/222 passed |
| Protected files (`docs/ui-refresh/do-not-touch.md` paths unchanged from HEAD) | passed |
| Type check (`tsc -p tsconfig.app.json`) | 0 errors |
| `npm run docs:check` | passed |

Screenshots were taken with the repository's isolated-profile Electron / DevTools harness: Playwright is not installed and no dependency was added. They are in `screenshots/before/` and `screenshots/after/`.
