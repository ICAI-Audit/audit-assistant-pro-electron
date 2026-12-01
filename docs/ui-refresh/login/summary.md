# Sign-in and Sign Up redesign (T-114)

UI only: authentication, Zod validation, IPC, handlers, routes and remembered-email storage are unchanged. Built from `44-login-d.png` and `49-signup-d.png` with the blue tokens of the colour swap (no crimson). Screenshots in `before/` (after the colour swap, 1536x864 and 1280x720) and `after/` (1536x864, 1280x720, 2560x1440 and 1000x720; with and without an error), synthetic data.

## Result

- Two halves: form on white (brand, centred form up to 420px, terms line) and a static preview panel with three cards and the welcome notice. Below 1100px the preview is hidden, the form centres and the notice moves under it.
- No page scrollbar in any captured size, including Sign Up with an error at 1280x720.
- The welcome notice shows the application's own lines (`BUILD_MESSAGE`), joined by " · ", with the build details still on hover. The red bordered box is gone from this page.

## Differences from the previous page and from the mockups

- Stated text changes only: "Welcome back" / "Sign in to continue to your engagements", "Create your account" / "Set up AuditPro for your practice", and the clear button is now titled and labelled "Clear saved email". The logo icon changed from a building to a document.
- Added: a local show / hide button on each password box on Log In and Sign Up (changes only the box type). The Reset and Update Password views keep their controls and sit in the left half.
- The Log In / Sign Up tab panel itself is no longer a Tab stop, so Tab goes from the tabs to the fields.
- Tab order keeps the earlier document order, so "Forgot password?" (on the Password label row) comes before the Password box.
- The preview's "4 of 10 done" with five rows, 68% and review-note counts are illustrative, as drawn.

## Not restylable without a logic change

- "Terms of Service" and "Privacy Policy" are blue as drawn but are **not links**: the application has no page, file or address for them. They are plain text, not in the tab order. Owner to supply the targets.

## Checks

| Check | Result |
| --- | --- |
| Behaviour script in the real application (isolated profile) | 16 of 19 passed as written. The two tab-order items differ only in the name the script read for the tab (a generated id); the sequences are as expected. The ring is declared 2px and computes to 1.6px (two device pixels) at this machine's 125% display scale |
| Page scroll at each captured size | none (`after/metrics.json`) |
