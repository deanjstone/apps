---
version: alpha
name: myargus
description: >
  Shared design system for all example.invalid apps. Dark-first, minimal chrome,
  system-font stack. Each app carries a single accent colour on top of the
  shared neutral base.
colors:
  background: "#030712"
  surface: "#111827"
  surface-raised: "#1f2937"
  border: "#1f2937"
  text-primary: "#ffffff"
  text-secondary: "#9ca3af"
  text-muted: "#6b7280"
  text-subtle: "#4b5563"
  # Shell app accent (avatar, link hovers, quick-link active)
  accent-shell: "#eab308"
  # Text on an accent-shell fill (avatar initial) — the background value, fixed across themes
  accent-shell-foreground: "#030712"
  # Knowledge app accent (focus rings, progress bars, interactive states)
  accent-knowledge: "#d946ef"
  # Stockade app accent (focus rings, active nav, scanner target, low-stock chips)
  accent-stockade: "#60a5fa"
  # CTA — white pill on the dark background
  action: "#ffffff"
  action-text: "#030712"
  # Semantic
  error: "#f87171"
  error-surface: "rgba(127,29,29,0.4)"
  error-border: "#7f1d1d"
  success: "#4ade80"
  success-surface: "rgba(2,44,34,0.4)"
  success-border: "#14532d"
  warning: "#f59e0b"
typography:
  display:
    fontFamily: system-ui, -apple-system, sans-serif
    fontSize: 1.875rem
    fontWeight: 700
    letterSpacing: -0.025em
  h1:
    fontFamily: system-ui, -apple-system, sans-serif
    fontSize: 1.875rem
    fontWeight: 700
    letterSpacing: -0.025em
  h2:
    fontFamily: system-ui, -apple-system, sans-serif
    fontSize: 1.5rem
    fontWeight: 600
    letterSpacing: -0.025em
  h3:
    fontFamily: system-ui, -apple-system, sans-serif
    fontSize: 1.25rem
    fontWeight: 600
  body:
    fontFamily: system-ui, -apple-system, sans-serif
    fontSize: 0.875rem
    lineHeight: 1.5
  body-relaxed:
    fontFamily: system-ui, -apple-system, sans-serif
    fontSize: 0.875rem
    lineHeight: 1.625
  caption:
    fontFamily: system-ui, -apple-system, sans-serif
    fontSize: 0.75rem
  label-caps:
    fontFamily: system-ui, -apple-system, sans-serif
    fontSize: 0.75rem
    fontWeight: 500
    letterSpacing: 0.1em
  mono:
    fontFamily: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace
    fontSize: 0.875rem
rounded:
  sm: 8px
  md: 12px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
components:
  card:
    background: "{colors.surface}"
    borderColor: "{colors.border}"
    borderRadius: "{rounded.md}"
    padding: 24px
  card-hover-shell:
    borderColor: "#374151"
  card-hover-knowledge:
    borderColor: "#581c87"
  input:
    background: "{colors.surface-raised}"
    borderColor: "{colors.border}"
    borderRadius: "{rounded.sm}"
    textColor: "{colors.text-primary}"
    placeholderColor: "{colors.text-subtle}"
    padding: 10px 16px
  input-focus-shell:
    borderColor: "#6b7280"
  input-focus-knowledge:
    borderColor: "{colors.accent-knowledge}"
  button-primary:
    background: "{colors.action}"
    textColor: "{colors.action-text}"
    borderRadius: "{rounded.sm}"
    fontWeight: 600
    fontSize: 0.875rem
    padding: 10px 18px
  button-ghost:
    background: transparent
    textColor: "{colors.text-muted}"
    hoverTextColor: "{colors.text-primary}"
  button-fuchsia:
    background: "#2d0a3f"
    textColor: "{colors.accent-knowledge}"
    borderColor: "#581c87"
    borderRadius: "{rounded.sm}"
    fontSize: 0.75rem
    padding: 6px 12px
  button-danger:
    background: "#7f1d1d"
    textColor: "{colors.text-primary}"
    borderRadius: "{rounded.sm}"
    fontSize: 0.75rem
  avatar:
    background: "{colors.accent-shell}"
    textColor: "{colors.action-text}"
    borderRadius: "{rounded.full}"
    size: 48px
    fontWeight: 700
  skeleton:
    background: "{colors.surface-raised}"
    borderRadius: "{rounded.sm}"
  progress-bar:
    track: "{colors.surface-raised}"
    fill: "{colors.accent-knowledge}"
    height: 4px
    borderRadius: "{rounded.full}"
  badge-fuchsia:
    background: "#2d0a3f"
    textColor: "{colors.accent-knowledge}"
    borderColor: "#581c87"
    borderRadius: "{rounded.sm}"
    fontSize: 0.6875rem
    padding: 2px 8px
  nav-header:
    background: "{colors.background}"
    borderColor: "{colors.border}"
    height: 56px
    padding: 0 24px
---

## Relationship to `deanjstone/frontend`

**This document extends [`frontend`](https://github.com/deanjstone/frontend)'s
`DESIGN.md`; it does not replace it.**

- **`frontend` is the base.** Component structure and behaviour, the core
  neutral/primary token set, radii, focus ring, and the shadcn registry that
  `apps/*/components.json` pins. Consumed through the registry, never forked.
- **This document is the extension layer.** Everything the base deliberately
  omits: the per-app accent slots (`accent-shell`, `accent-knowledge`) and the
  semantic `success` / `warning` families. These are additive — they do not
  contradict the base, they fill gaps in it.

Where both define the same concept, **the base wins**: use `destructive` rather
than the legacy `error` triplet, `primary` rather than `action`, and
`background` / `border` / `muted-foreground` rather than the raw hexes in the
`colors` frontmatter above. Those entries are retained for apps that have
not migrated yet. The same goes for the Tailwind palette-class snippets further down
(`bg-gray-900`, `border-gray-800` …): migrated apps write those values as
tokens (`bg-card`, `border-border` …), and each one's `no-palette-classes`
test enforces it.

### The shell on frontend v3

`apps/shell` is on frontend v3.0.2: the theme, `app-shell`,
`app-switcher` and `settings-page` blocks, with the visitor's theme and Light / Dark /
System choice (Ocean by default) instead of forced dark. It no longer defines the
extension tokens above. The same meanings are carried by registry tokens, so a theme
change moves them with it and light mode keeps its contrast:

| Was | Now |
|---|---|
| `accent-shell` (avatar, progress, links, Admin badge) | `primary` |
| `success`, `success-surface`, `success-border` (confirmations, completed steps) | `chart-2` (emerald) with `/10` and `/40` opacity |
| `warning` (caution hints, missing results) | `chart-3` (amber) |

`accent-knowledge`, and the rest of this file's extension layer, still apply to the apps
that have not moved to v3.

The jobs module (`apps/shell/src/modules/jobs`, merged into the shell) was built as its own app on v3.1.0 from the start: `app-shell`, `page-header`, `empty-page`, `skeleton`, the registry `table`, `badge` (fit and status), Ocean by default, and only registry tokens. It was a copy of the briefings layout with the Supabase session of the reader; inside the shell it uses the shell's frame.

The briefings module (`apps/shell/src/modules/briefings`, merged into the shell) is on
frontend v3.1.0 the same way: `page-header` for the date, `empty-page` and `skeleton`
inside the shell's `app-shell`, and it follows the shell's theme. The page's sections are the
briefing and the 14-day list (Days jumps to it on a phone). Its links use `primary` (was `accent-shell`); it used no `success`,
`warning` or `accent-knowledge`. Where it needs state colour, the v3.1.0 `success`, `warning`,
`unreachable` and `critical` tokens and Badge variants apply, not the shell's `chart-2` / `chart-3`
stand-ins.

### Stockade on frontend v3

`apps/stockade` is on frontend v3.1.0: the theme, `app-shell`, `login`,
`settings-page`, `page-header` and `empty-page` blocks, with the visitor's theme and
Light / Dark / System choice (Ocean by default) instead of forced dark. The blue accent
and the local `success` / `warning` extension tokens are gone; v3.1.0's theme defines
status colours itself, so a theme change moves them too:

| Was | Now |
|---|---|
| `accent-stockade` blue (focus rings, active nav, scanner target, checked checkboxes) | `primary` and `ring` |
| `success` chip (stock "OK") and `warning` chip ("Expires soon") | `Badge` `success` and `warning` variants |
| category and location chips (`chart-4`, `primary` tints) | `Badge` `secondary` and `outline` |
| PWA colours `#030712` | Ocean's background: manifest `#17212b`, `theme-color` meta `#f5f7f8` light / `#17212b` dark |

The app icon (`#1e40af` blue) is unchanged.

### knowledge on frontend v3

The knowledge module (`apps/shell/src/modules/knowledge`, once `apps/knowledge`) took frontend v3.1.0: the theme, `app-shell`, `settings-page`,
`login`, `page-header` and `empty-page` blocks, with the visitor's theme and Light / Dark / System
choice instead of forced dark. The fuchsia `--primary`/`--ring` override and the local `success-*`
tokens are gone; `primary`, `ring`, `success` and `warning` come from the theme.
The PWA colours are the Ocean light and dark `--background`.

### The reader on frontend v3

`apps/reader` is on frontend v3.1.0: the theme, `app-shell`, `app-switcher`,
`settings-page`, `page-header`, `login` and `empty-page` blocks, and the visitor's theme and
Light / Dark / System choice (Ocean by default) instead of forced dark. It never had its own
entry in the tables above. What changed for its colours:

| Was | Now |
|---|---|
| Indigo `--primary` and `--ring` (dark only) | the theme's `primary` and `ring` |
| `text-warning` (favourite star, offline notice), `text-success` (saved) | the same class names, now backed by v3.1.0's status tokens (not the shell's `chart-3` stand-in) |
| `prose-slate prose-invert` on the article body | `article-prose.css`: the typography plugin's variables point at the theme tokens, so the article follows theme and mode with no invert class |
| PWA `theme_color`, `background_color` and the `theme-color` meta (`#0f172a`) | Ocean's `--background`: `#f5f7f8` light, `#17212b` dark (the meta picks by `prefers-color-scheme`; the manifest has one slot, so it takes light) |

`link-pill.css` matches the registry's `link-pill-css` item: its tints are at least 5:1 on every theme's
background, light and dark (`v3-adoption.test.ts`). Label colours stay the owner's own picks,
inline; the label text is the page foreground so a pale pick stays readable in light mode.

### Reading this the wrong way round

`frontend`'s DESIGN.md states a **Guest Rule** — its core palette is
chroma-zero, and any hue must be carrying meaning. That rule governs *the base
palette*, and it is why the base ships no accent, success or warning colour. It
is **not** a prohibition on this document defining them: the accent and
semantic families here are exactly the "carrying meaning" case the rule
contemplates, chosen deliberately per app.

Applying the Guest Rule to strip colour that *this* document specifies is a
misreading, and one that has already cost a round of rework — the shell's gold
link hover, green success confirmations and amber caution hints were all
removed on that basis before being restored. Check this file before deciding a
colour is unsanctioned.

## Overview

myargus is a personal productivity platform on a single dark canvas. The
aesthetic is **quiet utility**: maximum content, minimum decoration. No
gradients, no shadows, no illustrations — depth comes from layered neutral
surfaces. Every app shares the same base tokens and differs only in its
accent colour.

Apps in the system:
- **shell** (`example.invalid`) — launchpad and auth. Accent: gold `#eab308`.
- **knowledge** (`example.invalid/knowledge/`) — semantic AI chat graph. Accent: fuchsia `#d946ef`.
- **stockade** (`stockade.example.invalid`) — household inventory. Accent: the theme's `primary` (frontend v3; blue `#60a5fa` retired, see "Stockade on frontend v3").

budget (`budget.example.invalid`) lives in its own repo, `example-owner/private-repo`, and is
not covered here.

When building a new app, pick one accent and wire it into the shared slots.
Never introduce a second accent in the same app.

## Colors

The palette is a four-level neutral stack with a single per-app accent.

- **Background (`#030712`):** Near-black canvas. The lowest layer — every
  surface lifts above it.
- **Surface (`#111827`):** Cards, modals, nav drawers. The primary content
  layer.
- **Surface-raised (`#1f2937`):** Inputs, skeletons, code blocks. One step
  above the card.
- **Border (`#1f2937`):** Same value as surface-raised by intent — borders are
  invisible unless the adjacent surfaces differ in elevation.
- **text-primary / secondary / muted / subtle:** Four steps from white to
  dark gray. Use primary for titles, secondary for supporting copy, muted for
  labels and metadata, subtle for disabled or placeholder text.
- **action white:** CTA buttons are white on this background — maximum
  contrast without introducing a colour. Apply sparingly: one primary action
  per view.
- **Accent slots:** Shell accent `#eab308` (avatar fill, link hover),
  knowledge accent `#d946ef` (focus rings, progress bars, interactive chips,
  hover borders on cards), and stockade accent `#60a5fa` (focus rings, active
  nav item, scanner viewfinder target, checked checkboxes). Accents are never
  used for backgrounds wider than a chip or progress bar.

  Contrast on the `#030712` background: gold 10.50:1, fuchsia 5.82:1, blue
  7.92:1 — all clear the 3:1 floor for UI components (WCAG 1.4.11), and all
  three clear 4.5:1 for text. Any future accent must do the same, and must sit
  far enough from the existing hues (gold 45°, fuchsia 292°, blue 213°) to be
  told apart at chip size.

Semantic colors (error, success, warning) follow a consistent pattern:
text in the `*-400` shade, surface at `*-950/40` opacity, border at `*-900`.

## Typography

All apps use the system-ui font stack — no external fonts are loaded.
This keeps the first paint fast on all platforms and gives native feel.

Type scale decisions:
- `label-caps` (0.75rem, weight 500, `tracking-widest`, `uppercase`) is the
  section-heading pattern used everywhere to separate content zones without
  a heavy visual divider.
- `body` (0.875rem / 14px) is the default. Most UI copy is at this size.
- `caption` (0.75rem / 12px) is reserved for metadata and timestamps — never
  body copy.
- `mono` is used inline for technical strings (API keys, commit hashes,
  code snippets). Do not use for prose.

## Layout

All pages follow a **narrow-column, generous-padding** layout:
- Max-width: `48rem` (768px) for shell; `42rem` (672px) for knowledge detail views.
- Horizontal padding: `1.5rem` (24px) on mobile, same on desktop — no breakpoint change.
- Vertical page top padding: `2.5rem` (40px).
- Section gaps: `2.5rem` (40px) between major sections on a page.
- In-section gaps: `1rem` (16px) between list items; `0.75rem` (12px) for denser lists.

Nav header is always `56px` tall, `border-b border-gray-800`, `bg-gray-950`.
Content starts immediately below — no secondary nav.

## Shapes

Two radii in active use:
- **`rounded-lg` (8px):** Inputs, code blocks, inline badges, small buttons.
- **`rounded-xl` (12px):** Cards, modals, dropzones, form panels, large buttons.
- **`rounded-full`:** Avatars, pill tags, progress bars, spinner rings.

Do not mix radii within the same component (e.g. a card with rounded-xl
should not contain a button with rounded-2xl).

## Components

### Card

Dark surface (`#111827`) with a 1px border (`#1f2937`). On hover, the border
lightens one step: shell uses `#374151` (gray-700), knowledge uses `#581c87`
(fuchsia-900). Cards never have shadows.

```jsx
<div className="rounded-xl border border-gray-800 bg-gray-900 p-6 hover:border-gray-600 transition-colors">
```

### Input

Three layers visible: `bg-gray-800` (surface-raised) inside a `border-gray-700`
ring, placeholder in `text-gray-500`. On focus the border colour shifts to
the app accent — `gray-500` in shell, `fuchsia-600` in knowledge.

### Buttons

- **Primary:** `bg-white text-gray-950 rounded-lg font-semibold` — the only
  white element on the page, reserved for the single most important action.
- **Ghost:** Transparent, `text-gray-500`, hover to `text-white`. Used for
  secondary and cancel actions inline with a primary.
- **Fuchsia (knowledge only):** `bg-fuchsia-950 text-fuchsia-400 border border-fuchsia-900`,
  hover to `bg-fuchsia-900`. Used for knowledge-specific actions (sync, export).
- **Danger:** `bg-red-950 text-red-400 border border-red-900`. Destructive
  operations only; always requires a confirmation step before execution.

### Avatar

`w-12 h-12 rounded-full bg-yellow-500 text-gray-950 font-bold` — single
initial. Fixed to 48×48px. Shell only; other apps use profile initials or
an icon in the nav.

### Label-caps Section Header

```jsx
<h2 className="text-xs font-medium text-gray-500 uppercase tracking-widest mb-4">
  Section title
</h2>
```

This is the standard section separator. Never use `<h2>` with any other
styling as a section header within a page — reserve bold/large type for
true document headings.

### Skeleton

`animate-pulse bg-gray-800 rounded-lg` — matches surface-raised exactly so
the skeleton feels embedded rather than overlaid.

### Progress bar

Two-layer: `bg-gray-800 rounded-full` track, `bg-fuchsia-600 rounded-full`
fill. Height 4px for page-level progress (embed banner), 2px for inline.

### Status messages

```jsx
// Error
<p className="text-sm text-red-400 rounded-lg border border-red-900 bg-red-950/40 px-4 py-3" />
// Success
<p className="text-sm text-green-400 rounded-lg border border-green-900 bg-green-950/40 px-4 py-3" />
```

Never use background-only status colours without the matching border.

## Do's and Don'ts

- **Do** keep every page to one white CTA. A second white button reads as
  confusion, not emphasis.
- **Do** use `transition-colors` on every interactive element — 150ms default
  is sufficient.
- **Don't** add drop shadows. Surface layering creates sufficient depth.
- **Don't** introduce a colour that isn't in the token set without a matching
  ADR entry.
- **Don't** render body copy below `0.875rem` — `0.75rem` is reserved for
  metadata and labels only.
- **Don't** add a second accent to any app. If a new semantic role needs a
  colour, map it to an existing token (e.g. use `warning` for caution states,
  not a custom amber).
- **Do** use `uppercase tracking-widest` for section labels — never for body
  text or button labels.
