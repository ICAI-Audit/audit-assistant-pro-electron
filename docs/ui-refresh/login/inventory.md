# Sign-in redesign: inventory (T-114)

| Item | File |
| --- | --- |
| Sign-in, Sign Up, Reset and Update Password views | `src/pages/Auth.tsx` |
| Scoped styles (`.auth-split`) | `src/pages/auth.css` (new) |
| Decorative preview panel | `src/components/auth/AuthPreview.tsx` (new) |
| Welcome notice (new one-line `pill` variant; header and box variants unchanged) | `src/components/layout/BuildInfoLabel.tsx` |
| Notice text (not edited) | `src/config/buildMessage.ts` |
| Brand and danger tokens (not redefined) | `src/index.css` |
| Mockups (outside the repository) | `44-login-d.png`, `49-signup-d.png` |

Every element and handler is listed in [feature-parity.md](feature-parity.md).
