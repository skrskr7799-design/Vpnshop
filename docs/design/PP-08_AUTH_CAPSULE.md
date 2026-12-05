# PP-08 — MZT Auth Capsule

Approved: capsule above the existing auth heading, two equal segments with shared MZT icons, violet active surface and muted inactive text. 44px minimum target, 220ms sliding indicator on inline transitions, reduced-motion and forced-color support. Preserve the existing signature scene, brand, clipped panel, typography and form controls.

## Behavior
- Login opens the existing lazy registration component immediately, including from the email-first step. Returning restores the previous login step and email; the password is cleared on entry to registration.
- Direct /register remains available through the existing guest guard. Its capsule links to /login. The existing confirmation/closed screens retain their back action.
- Registration disabled by product config is visibly disabled on login; pending login, passkey and registration mutations disable switching. No new API calls or changes to OAuth, passkey, activation, email verification, session or backend policy.
- Normal registration no longer needs a duplicate back link. Login no longer needs a duplicate registration link under the password form.

## Verification
Browser smoke exercises inline switching in both login stages, retained email, cleared password, no login/register submission from switching, direct route return. Visual QA covers the existing login, passkey, registration, OAuth screens and disabled-registration login at the responsive matrix widths. CI and screenshot review are required before acceptance.

## Performance follow-up
The first PP-08 CI reached the initial JS gzip gate at 153,885 bytes (budget 153,600). Keep the budget unchanged. Extract existing Google and Telegram SVG artwork into same-origin, non-inlined Vite assets, loaded only when their provider buttons are rendered. Keep dimensions, accessibility and provider behavior. Browser smoke verifies both images load successfully; CI must confirm the byte budget and visual matrix.
