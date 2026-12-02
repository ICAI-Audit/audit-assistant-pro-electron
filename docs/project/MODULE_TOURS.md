# Module tours (T-114, F-033)

Owner request, 2 December 2026: include the animated module-tour GIFs in the application as the help for every module, on a new branch `GIFs`, for review and approval through a pull request.

## What the user sees

- A **Module tour** button (play icon) in the shared top bar, beside the keyboard-shortcuts button, on every screen that has the top bar. Its tooltip names the tour of the screen on view; **F1** opens the same window.
- The window plays the tour of the current module and repeats it. Each step shows a short heading and explanation on the left and a close-up of the screen with an arrow; a step stays for about seven seconds. A list switches to any other module's tour, marked "(this screen)" for the current one.
- Screens without their own tour open the nearest one: Select Engagement, sign-in and Settings open Getting Started; Risk Register opens Materiality & Risk Assessment; Misstatements opens Completion; the GST screens open VERA Tools.

| No. | Tour | Opens on | Steps |
| --- | --- | --- | --- |
| 01 | Getting Started | Select Engagement, Settings, any screen without a tour | 17 |
| 02 | Dashboard | `/` | 13 |
| 03 | Assignments | `/engagements` | 16 |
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
| 19 | Admin Settings | `/admin/settings` | 11 |

The step counts are those of the recorded GIFs and are kept in `src/lib/moduleTours.ts`.

## Implementation

- `src/lib/moduleTours.ts`: the tour list, route-to-tour matching (longest matching route; `/` matches only the Dashboard) and the file names.
- `src/components/help/ModuleTourHelp.tsx`: the button, the F1 key and the window. The GIFs are imported with `import.meta.glob`, so Vite bundles them into `dist/assets` once; nothing is fetched from outside the application and nothing is stored.
- `src/components/layout/Header.tsx`: mounts the button in the top bar.
- `src/assets/help-tours/NN-<id>.gif`: 19 GIFs, 1920 x 1080, recorded from the production build of `main` at the base commit named in the [handoff](SESSION_HANDOFF.md). The 3840 x 2160 originals were delivered to the owner separately and are not in the repository.
- `src/lib/moduleTours.test.ts`: every tour has a GIF that starts with `GIF89a`, the 19 positions are 1 to 19, and each route opens the right tour.

No IPC, database, main-process or permission change. The bundled GIFs add their size to the installer (see the handoff for the total).

## How the tours were made

The recorder and renderer are on the documentation branch `docs/user-manual` (`docs/manual/scripts/make_tours.py`, `docs/manual/scripts/tours/`). They start the production build on a throw-away profile restored from the manual's synthetic snapshot, sign in through the real form, drive each module with invented data (Demo Industries Private Limited, Demo Retail Private Limited, FY 2024-25, a synthetic trial balance built from the application's own template) and photograph each step at twice the screen density. The renderer composes the slides in the owner's sample layout and timing (350, 100, 100 and 6,500 ms per step). Requests to the Feedback page's outside analytics service are blocked while recording and Submit Feedback is never pressed.

To refresh the tours after a UI change: on `docs/user-manual`, merge `main`, run `npm run build`, then `python docs/manual/scripts/make_tours.py --keep-going --app-dir <this repository>/src/assets/help-tours`, update the step counts in `src/lib/moduleTours.ts`, and review every tour before committing.

## Limits

- The tours show the application as it was at the recording commit. A later UI change makes the affected tour out of date until it is re-recorded.
- Where a feature did not work at recording time the tour says so rather than hiding it, for example Clear Note in Review Notes and the pre-filled sample items in Completion; these are recorded as defects on the documentation branch (`docs/manual/_findings.md`, FND-20 to FND-24) and are not fixed by this change.
- Screens drawn without the top bar (the sign-in screen) have no button; Getting Started covers them.
- The window shows a GIF: it cannot be paused or stepped through, and its text is not read by a screen reader beyond the image description.
