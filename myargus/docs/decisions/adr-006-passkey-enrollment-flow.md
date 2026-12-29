---
title: ADR-006 — Passkey enrollment flow
status: accepted
date: 2026-06-15
---

# ADR-006: Passkey enrollment flow

## Context

ADR-005 committed to passkeys (WebAuthn) as the sole auth method for example.invalid — no passwords, no OAuth, no magic links. Supabase Auth now ships native passkey support (experimental, requires `@supabase/supabase-js` ≥ v2.105.0).

Access to myargus is intentionally controlled — the system is personal infrastructure, not a public product. This raises a design question: how does an authorised user get a passkey in the first place?

WebAuthn imposes a hard constraint: the private key is generated on the user's device and never leaves it. An admin cannot create or pre-provision a passkey on a user's behalf. What the admin controls is **who is permitted to enroll**, not the credential itself.

Two user classes are in scope:

- **Primary user (Sam):** the system owner; must be able to self-enroll without a dependency on another admin
- **Delegated users:** other users, trusted parties; require explicit admin authorisation before they can enroll

## Decision

### Enrollment flow

```
Admin creates account (Admin API / dashboard)
  └─ Admin generates one-time invite link (generateLink type=invite)
       └─ User opens link on their device → temporary session
            └─ /setup/enroll page → registerPasskey()
                 └─ Passkey bound to device; invite session consumed
                      └─ Redirect to / → normal passkey sign-in from here on
```

### Primary user (self-enrollment) bootstrap

The first account cannot use the above flow because there is no admin yet. Bootstrap steps (one-time, manual):

1. Create Sam's account via Supabase dashboard (email, no password)
2. Generate an invite link via dashboard (Auth → Users → Send invite)
3. Open the link in the target browser/device → lands on `/setup/enroll`
4. Register the passkey — enrollment complete

After this, Sam is the admin and all subsequent users follow the delegated flow.

### Implementation components

| Component | Path | Purpose |
|-----------|------|---------|
| Supabase client opt-in | `apps/shell/src/lib/supabase.ts` | Add `auth: { experimental: { passkey: true } }` |
| Enrollment page | `apps/shell/src/pages/setup/Enroll.tsx` | Calls `registerPasskey()`, guarded by active session |
| Route | `/setup/enroll` | Auth-required; redirect to `/` after success |

### Admin capabilities (post-enrollment)

```ts
// List a user's passkeys
supabase.auth.admin.passkey.listPasskeys({ userId })

// Revoke (e.g. lost device)
supabase.auth.admin.passkey.deletePasskey({ userId, passkeyId })

// Remove access entirely
supabase.auth.admin.deleteUser(userId)
```

Admin status is carried as a custom claim in the Supabase JWT (`app_metadata.is_admin: true`), set manually via the dashboard or Admin API. The admin API checks this claim server-side.

### Package version requirement

`@supabase/supabase-js` must be upgraded from `^2.49.8` to `^2.105.0` in `apps/shell/package.json`.

## Consequences

- No self-service sign-up path exists — this is intentional
- If Sam loses all enrolled devices and has no backup passkey, recovery requires Supabase dashboard access (out-of-band)
- The invite link flow is email-based; the invite email must be deliverable (Supabase SMTP config required before onboarding delegated users)
- Passkey registration is per-device; a user who authenticates across multiple devices must enroll each one separately
- The `experimental` flag on the Supabase client means the passkey API may change in a future `supabase-js` release; pin the minor version once the feature exits experimental

## Alternatives considered

**Magic link as ongoing auth (not just enrollment):** rejected per ADR-005 — magic links are phishable via email compromise and add a dependency on email delivery for every sign-in.

**Admin-provisioned hardware security keys (FIDO2 tokens):** would require physically handing the user a device and pre-registering it, which is operationally heavier than the invite flow with no meaningful security gain for this use case.

**Third-party passkey service (Hanko, Corbado):** unnecessary given Supabase now provides native support; avoids adding a vendor.

## References

- ADR-004: Single Supabase project
- ADR-005: Passkeys as auth standard
- Supabase passkey docs: https://supabase.com/docs/guides/auth/passkeys
- `@supabase/supabase-js` minimum version: v2.105.0
