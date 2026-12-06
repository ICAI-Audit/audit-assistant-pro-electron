# Module tours and Help Centre (T-114, T-126; F-033, F-034)

Owner requests:

- 2 December 2026 (T-114): include the animated module-tour GIFs in the application as the help for every module (branch `GIFs`, pull request #140, merged).
- 2 December 2026 (T-126): make the tours twice as fast, replace the small play icon with a clearly visible **Help** button, and add a Help module with every tour in one place (branch `help-centre`). The owner chose the solid blue Help button, the list-and-player layout, and re-recording every tour on the redesigned interface. After seeing it in the app, the owner moved the Help Centre out of the left menu into the **Help** menu at the top of the window, beside About ICAI VERA.

## What the user sees

- **Help button.** A solid blue **Help** pill with an **F1** hint in the shared top bar, on every screen that has the top bar. Clicking it, or pressing F1, opens a window that plays the tour of the screen on view and repeats it. A list in the window switches to any other module's tour ("(this screen)" marks the current one), and **All tours in the Help Centre** opens the Help Centre on the tour shown.
- **Help Centre.** **Help > Help Centre** in the menu bar at the top of the window (beside **About ICAI VERA**), or the link in the Help window, opens the Help Centre (`/help`). It is open to every signed-in user, with or without an engagement. The tours are listed on the left by the left menu's colour-coded stages (Start here, Setup, Plan, Execute, Report, Support, Administration), each with its play time. The chosen tour plays on the right with **Previous**, **Restart** and **Next**; **Enlarge** shows it at nearly the full window. `?tour=<id>` opens a given tour.
- **Speed.** Each step shows for about 3.5 seconds (180, 50, 50 and 3,250 ms: the arrow grows, then the step holds), half the timing of the owner's original sample.
- Screens without their own tour open the nearest one: Select Engagement, sign-in, Settings and the Help Centre open Getting Started; Risk Register opens Materiality & Risk Assessment; Misstatements opens Completion; the GST screens open VERA Tools.

| No. | Tour | Opens on | Steps |
| --- | --- | --- | --- |
| 01 | Getting Started | Select Engagement, Settings, Help Centre, any screen without a tour | 17 |
| 02 | Dashboard | `/` | 13 |
| 03 | Assignments | `/engagements` | 17 |
| 04 | Permanent File | `/permanent-file` | 16 |
| 05 | Appointment & Engagement | `/appointment` | 19 |
| 06 | Compliance Applicability | `/compliance-applicability` | 13 |
| 07 | Materiality & Risk Assessment | `/materiality`, `/risks` | 23 |
| 08 | Audit Execution | `/audit-execution`, `/programs-new`, `/procedures/...` | 13 |
| 09 | Financial Statement Review | `/financial-statement-review` (and its redirects) | 28 |
| 10 | Audit Report | `/audit-report` | 18 |
| 11 | Tax Audit | `/tax-audit` | 12 |
| 12 | Review Notes | `/review-notes` | 7 |
| 13 | Evidence Vault | `/evidence` | 9 |
| 14 | VERA Tools | `/audit-tools`, `/caat-tools`, GST screens | 15 |
| 15 | Feedback | `/feedback` | 5 |
| 16 | Audit Trail | `/audit-trail` | 6 |
| 17 | Completion | `/completion`, `/misstatements` | 8 |
| 18 | Admin | `/admin` | 6 |
| 19 | Settings (recording shows the old Admin Settings) | `/settings` | 11 |

The step counts are those of the recorded GIFs and are kept in `src/lib/moduleTours.ts`, which also gives each tour its stage and play time.

## Implementation

- `src/lib/moduleTours.ts`: the tour list with stages, route-to-tour matching (longest matching route; `/` matches only the Dashboard), file names, play times (`STEP_SECONDS` = 3.53) and previous / next.
- `src/components/help/tourGifs.ts`: the GIF URLs. The GIFs are imported with `import.meta.glob`, so Vite bundles them into `dist/assets` once; nothing is fetched from outside the application and nothing is stored. A play counter in the query string restarts a GIF from its first step.
- `src/components/help/ModuleTourHelp.tsx`: the Help button, the F1 key and the tour window.
- `src/pages/HelpCentre.tsx` and the `/help` route in `src/App.tsx` (signed-in users, no engagement needed).
- Help > Help Centre: `electron/main.cjs` (application menu) sends `help:open-help-centre` to the window, with no data; `electron/preload.cjs` exposes `electronAPI.onOpenHelpCentre`; `src/components/help/HelpMenuBridge.tsx` (mounted in the router) opens `/help`; `src/components/help/helpMenu.ts` holds the subscription, tested in `helpMenu.test.ts`.
- `src/assets/help-tours/NN-<id>.gif`: 19 GIFs, 1920 x 1080, recorded from the production build named in the [handoff](SESSION_HANDOFF.md). The 3840 x 2160 originals were delivered to the owner separately and are not in the repository.
- Tests: `src/lib/moduleTours.test.ts` (every tour has a GIF that starts with `GIF89a`, positions 1 to 19, groups, play times, previous / next, route matching) and `src/pages/HelpCentre.test.tsx` (list, default tour, `?tour=`, unknown id). `src/components/layout/startupBranding.test.tsx` checks the Help button is in the top bar.

One main-to-window menu event (`help:open-help-centre`, no data, no reply); no database or permission change. The bundled GIFs add their size to the installer (see the handoff for the total).

## How the tours were made

The recorder and renderer are on the documentation branch `docs/user-manual` (`docs/manual/scripts/make_tours.py`, `docs/manual/scripts/tours/`). They start the production build on a throw-away profile restored from the manual's synthetic snapshot, sign in through the real form, drive each module with invented data (Demo Industries Private Limited, Demo Retail Private Limited, FY 2024-25, a synthetic trial balance built from the application's own template) and photograph each step at twice the screen density. The renderer composes the slides in the owner's sample layout at half its timing. Requests to the Feedback page's outside analytics service are blocked while recording and Submit Feedback is never pressed.

Since the T-118 security change the renderer's Content Security Policy forbids `eval`, which the recorder's page waits need, so the recorder lifts the policy for its own throw-away window through the DevTools protocol (`Page.setBypassCSP`). The application and its policy are unchanged.

To refresh the tours after a UI change: on `docs/user-manual`, merge the branch that carries the change, run `npm run build`, then `python docs/manual/scripts/make_tours.py --keep-going --app-dir <this repository>/src/assets/help-tours`. Update the step counts in `src/lib/moduleTours.ts`, then review every tour before committing. Getting Started shows the Help window and the Help Centre, so record it again once the new GIFs are in the build.

## Limits

- Tour 10 (Audit Report) and the manual's Audit Report screenshots show the screens as they were before T-147 (7 December 2026) and need re-recording once that change is merged.
- The tours show the application as it was at the recording commit. A later UI change makes the affected tour out of date until it is re-recorded.
- Where a feature did not work at recording time the tour says so rather than hiding it; these are recorded as defects on the documentation branch (`docs/manual/_findings.md`) and are not fixed by this change.
- Screens drawn without the top bar (the sign-in screen) have no Help button; Getting Started covers them, and the Help Centre is one click away after signing in.
- A GIF cannot be paused or stepped through (Restart and Previous / Next work per tour), and its text is not read by a screen reader beyond the image description.
