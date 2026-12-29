---
title: ADR-010 — Plans Feature for example.invalid
status: accepted
date: 2026-07-04
---

# ADR-010: Plans Feature for example.invalid

## Context

Implementation plans for private-repo projects are currently generated as self-contained HTML files
with progress state stored in localStorage. These are opened from disk in a browser. This
approach works for single-machine use but breaks down as soon as a plan needs to be accessed
from a second device (phone, self-hosted, Windows) — progress is not shared and there is no
canonical URL to hand off or resume from.

The impl-plan skill produces these HTML files today. As private-repo evolves toward agent +
agent-engine as the primary orchestration surface, plans become a natural first-class artifact:
Claude generates a plan, it appears on example.invalid, and progress can be tracked from any device
without manual file management.

The alternative — adding cross-device sync to the localStorage approach (e.g. via a shared
key in Supabase KV) — was considered but rejected as it adds complexity without a proper
home for the feature. example.invalid is the right surface for personal tooling of this kind, and
the platform already has Supabase, passkey auth, and a URL taxonomy that accommodates a
/plans route (ADR-008).

## Decision

Add a Plans feature to example.invalid:

- **Route:** `/plans` lists all plans; `/plans/<slug>` shows a single plan with interactive
  step tracking
- **State backend:** Supabase — plan definitions and step completion state stored in the
  existing single Supabase project (ADR-004); no separate service required
- **Auth:** passkey-gated (ADR-005) — plans are personal, not public
- **Publishing:** the impl-plan skill gains a publish mode that POSTs a plan definition to the
  agent-engine context API, which writes it to Supabase; the skill returns a example.invalid URL
  instead of a local HTML file path
- **UI:** matches the existing dark-theme interactive step UI (same visual design as the
  current HTML files, ported to the example.invalid shell app)
- **Offline / fallback:** the existing disk-based HTML generation is retained as a fallback for
  use before auth is available or for plans that should not be persisted remotely

## Consequences

- Plans become accessible from any device without file transfers or manual syncing
- Progress state is canonical — checking off a step on mobile is reflected on desktop
- The impl-plan skill output changes: primary output is a URL, secondary output is a local HTML
  file (for the disk-open fallback)
- Requires a Supabase migration to add a `plans` table and a `plan_steps` or JSONB steps
  column; agent-engine needs a `/plans` endpoint wired to Supabase
- The example.invalid shell app gains a new app entry point alongside reader and knowledge
- Scope is intentionally narrow: no sharing, no collaboration, no public plans — personal
  productivity tool only
