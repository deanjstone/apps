---
title: ADR-011 — pnpm Standard with Global CLI Tool Installs
status: accepted
date: 2026-07-09
context: cross-project package manager policy
---

# ADR-011: pnpm Standard with Global CLI Tool Installs

> **Canonical policy: moved to the private tracker.**
> This ADR records the policy's adoption in this repo. If the two disagree, ADR-008 wins; change
> the policy there (issue).

## Context

myargus already uses pnpm + Turborepo (`pnpm-lock.yaml`, `pnpm-workspace.yaml`) across all apps and shared packages. What was undecided: how dev-only CLI tools get installed across the monorepo — as per-package devDependencies, or globally via `pnpm add -g`.

## Decision

- App and shared-package dependencies stay local via `pnpm install` at the workspace root. No change.
- CLI/dev tools without per-package version sensitivity (linters, formatters, one-off codegen) install globally: `pnpm add -g <tool>`.
- pnpm + Turborepo remains the build orchestration standard; no npm/yarn.

## Rationale

- myargus is a multi-app workspace (shell, reader, knowledge, github, stockade, etc.) — global tooling avoids reinstalling identical CLI binaries per package.
- pnpm's global store dedupes content, so global installs add negligible disk cost even across many workspace packages.
- Matches the convention now applied across all active pnpm projects ([[the private tracker]]).
- Turborepo's per-package build/test pipelines are unaffected — only shared dev tooling installs shift to global, not build-critical dependencies.

## Consequences

- New dev tooling defaults to global install unless a package needs a pinned per-app version (e.g. a framework version that affects build output stays a local devDependency).
- CI runners need pnpm's global bin dir on `PATH`.
- No lockfile or Turborepo pipeline changes required now — applies to future tool additions.
