# Sign-in page redesign: feature parity (T-114)

Source: `src/pages/Auth.tsx` before the change. UI only: state, handlers, Zod schemas, IPC calls, routes and the remembered-email storage keys are not edited. Mockups: `44-login-d.png` and `49-signup-d.png`, drawn in the old crimson and built here with the blue tokens.

## Behaviour that must not change

| # | Element | Handler / behaviour |
| --- | --- | --- |
| 1 | Loading state | spinner while `useAuth().loading` |
| 2 | Redirect | signed-in user goes to `/` unless updating a password |
| 3 | Remembered email | loaded on mount from `icai_vera_remember_email` / `icai_vera_remember_me` |
| 4 | Reset link flow | `?reset=true` effect shows Update Password |
| 5 | Log In / Sign Up tabs | `setActiveTab`, clears error and success |
| 6 | Error box | `error` shown under the tabs |
| 7 | Success box | `successMessage` shown under the tabs |

## Log In

| # | Element | Handler / behaviour |
| --- | --- | --- |
| 8 | Email (`#login-email`, type email, required) | `setLoginEmail` |
| 9 | Password (`#login-password`, type password, required) | `setLoginPassword` |
| 10 | Forgot password? | `setShowForgotPassword(true)`, clears messages |
| 11 | Remember this email (`#remember-me`) | `setRememberMe` |
| 12 | Clear saved email (shown when ticked and email present) | `clearRememberedEmail`, unticks, empties email |
| 13 | Sign In (submit, Enter) | `handleLogin`: validation, `signIn`, save or clear the email |
| 14 | Sign In loading | disabled, spinner, "Signing in..." |

## Sign Up

| # | Element | Handler / behaviour |
| --- | --- | --- |
| 15 | Full Name (`#signup-name`, placeholder "CA Your Name", required) | `setSignupFullName` |
| 16 | Email (`#signup-email`, "you@firm.com", required) | `setSignupEmail` |
| 17 | Password (`#signup-password`, required) | `setSignupPassword` |
| 18 | Confirm Password (`#signup-confirm`, required) | `setSignupConfirmPassword` |
| 19 | Create Account (submit, Enter) | `handleSignup`: validation, `signUp` |
| 20 | Create Account loading | disabled, spinner, "Creating account..." |

## Other views and shared text

| # | Element | Handler / behaviour |
| --- | --- | --- |
| 21 | Reset Password view: Back to login, Email, Send Reset Link | `handleForgotPassword` |
| 22 | Update Password view: New, Confirm, Update Password | `handleUpdatePassword` |
| 23 | Brand: "AuditPro" and tagline | text |
| 24 | Welcome notice (3 lines from `BUILD_MESSAGE`), with build details on hover | `BUILD_MESSAGE`, `buildDetailLines()` |
| 25 | Terms line | "By signing up, you agree to our Terms of Service and Privacy Policy." |

## Result

Verified 1 December 2026 in the real application (isolated profile) and by reading the diff of `Auth.tsx` (markup only).

| Items | How | Result |
| --- | --- | --- |
| 3, 12 | remembered email stored, filled in after reload, cleared | [x] |
| 5, 6 | tab switch; validation error shown | [x] |
| 8, 9, 11, 13 | wrong password message; Enter signs in | [x] |
| 10, 21 | Reset Password view, Send Reset Link message, Back to login | [x] |
| 15-19 | validation message; Enter creates the account and signs in | [x] |
| 23-25 | screenshots; notice text checked | [x] |
| 1, 2, 4, 7, 14, 20, 22 | code unchanged; not driven separately | [x] by review |
