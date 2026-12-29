---
title: ADR-005 — Passkeys as Auth Standard for myargus
status: accepted
date: 2026-06-09
---

# ADR-005: Passkeys as Auth Standard

## Context

All `example.invalid` apps require authentication. Options evaluated:

- **Password + email** — phishing-susceptible; requires password reset flows
- **Magic link / OTP** — passwordless but email-dependent; adds latency; inbox access required on mobile
- **OAuth (Google, GitHub)** — delegates auth to third party; external dependency; privacy trade-off
- **Passkeys (WebAuthn)** — device-native; phishing-resistant; biometric UX; no shared secret stored server-side
- **Third-party passkey SaaS (Hanko, Passage)** — unnecessary given Supabase native passkey support

## Decision

All `example.invalid` apps use **passkeys (WebAuthn)** as the sole auth method via **Supabase Auth native passkey support**.

Configuration:
- RP ID: `example.invalid`
- RP Name: `myargus`
- Allowed origins: `https://example.invalid`, `https://*.example.invalid`

No password fallback. No OAuth providers. No magic links.

## Consequences

- `apps/shell` is the auth entry point; all other apps redirect to shell for sign-in
- Supabase Auth must be configured with passkeys enabled and RP ID set before any app goes to production
- Devices without passkey support (older Android, some Linux browsers) cannot sign in — acceptable for personal-use scope
- Session tokens shared across apps via the `example.invalid` cookie domain
- Enrollment flow defined in ADR-006
