# Sidebar redesign (T-118)

UI only, to the mockup (expanded 272px and 76px icon rail). One component, `src/components/layout/AppSidebar.tsx`, with its styles in `sidebar.css` (tokens at the top of the file). The old sidebar is replaced; no second sidebar exists. Backup of the originals: `../backup-before-sidebar-20261202` (patch and file copies, outside the repository).

- Groups SETUP, PLAN, EXECUTE, REPORT, SUPPORT, ADMINISTRATION with the colours, the same items in the same order; tiles tinted by group; active pill with accent bar and glowing tile; hover; focus ring; `aria-label` on every item (the name in the rail).
- Rail: 36px tiles, 40px active tile, dividers between groups, tooltip with the item name to the right, avatar at the bottom.
- The menu scrolls inside its area; brand, search and the profile card stay fixed, so Admin Settings never touches the profile card. The cut-off labels of the old sidebar no longer occur (names truncate with an ellipsis only in the very narrowest case and the full name is in the item's accessible name).
- Collapse / Expand button kept (last button in the sidebar), same state and automatic collapse below 1440px.
- Screenshots: `before/` and `after/`, expanded and collapsed at 1536x864, 1280x720 and 2560x1440, plus `sidebar-tooltip-1536x864.png`; `metrics.json` per size.
- Parity and placeholders: [feature-parity.md](feature-parity.md).

## Differences from the mockup

- At 1536x864 the whole list does not fit with the specified 30px rows, so the menu scrolls inside (it fits from about 1080px high).
- Icons are the application's existing icons, not the mockup's.
- Review Notes badge, Evidence Vault dot and the "62%" tooltip value are not shown (no data source; see the parity note). The Assignments badge is live.
- "Ctrl K" and the search box are visual only.

## Checks

`test:fsg` 438/438; `test:fsg-ui` 222/222 (it reads the sidebar links in order); Tax Audit short 26/26; protected files unchanged; `docs:check` passed after `docs:inventory`.
