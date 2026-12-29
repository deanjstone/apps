---
title: Stockade — Architecture Plan
status: approved
date: 2026-06-06
tags: [stockade, architecture, planning]
---

# Stockade — Architecture Plan (originally Hermes)

Self-hosted PWA for cataloguing household **possessions** and **consumables** in a single unified app, with a Supabase backend integrated with the existing stack.

## Stack

| Layer | Choice | Reason |
|---|---|---|
| Frontend | Vite + TypeScript + Tailwind CSS | Standard defaults; PWA via vite-plugin-pwa |
| DB / Auth / Storage | Supabase | Central data, photo uploads, auth, Realtime sync |
| Deploy | Vercel | Fast PWA hosting, no cold starts |
| Barcode scanning | `zxing-js/browser` | Works in iOS Safari (BarcodeDetector API doesn't) |
| Product lookup | OpenFoodFacts + UPCitemdb | Free, covers food + general products |

## Data Model (Postgres)

```sql
locations      id, name, parent_id, icon          -- hierarchical tree
categories     id, name, type (item|product|both)

items          id, name, category_id, location_id
               serial_number, purchase_date, purchase_price
               warranty_date, notes

products       id, name, category_id, location_id
               barcode, quantity, unit
               min_quantity, expiry_date, notes

attachments    id, entity_type, entity_id, storage_path, is_primary

shopping_list  id, product_id, quantity_needed, completed_at
```

Items and products are separate tables — field shapes are too different to unify cleanly.

## Integrations (priority order)

1. **Telegram via private-repo** — low stock alert when `quantity < min_quantity`; Supabase Edge Function on a schedule or triggered by Realtime
2. **Supabase Realtime** — sync across devices (phone adds item via barcode scan, desktop sees it immediately)
3. **CmdPal** — quick item lookup from Windows; read-only query against Supabase REST API
4. **NOTES** — weekly inventory snapshot as a vault note (`notes-export` Edge Function, pulled into the Syncthing-synced vault); see [notes-export.md](notes-export.md)

## Build Phases

| Phase | Deliverable |
|---|---|
| 1 | Supabase schema + auth + basic CRUD for items and products |
| 2 | Location tree, categories, photo uploads |
| 3 | Barcode scanning + product lookup API |
| 4 | Low stock view + shopping list |
| 5 | Telegram integration (low stock alerts) |
| 6 | PWA (offline cache, install prompt) |
| 7 | CmdPal extension — search items & products from Windows Command Palette |

## Decisions

- Supabase project: **new dedicated project** `project-ref` (your-region, free tier)
- Repo: `<other-checkout>/` (standalone, own GitHub repo)
- CmdPal extension: `cmdpal/HermesSearch/` — sideloaded MSIX, reads Supabase REST with anon key, no local auth
