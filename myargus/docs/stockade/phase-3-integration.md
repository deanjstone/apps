---
title: Phase 3 Integration Notes
status: pending
phase: 3
---

# Phase 3 Integration — `src/pages/products.ts`

Once Phase 2 lands and `src/pages/products.ts` is stable, apply the following changes to wire up barcode scanning and product lookup.

## 1. Add imports

At the top of `src/pages/products.ts`, add:

```ts
import { openScanner } from '../components/scanner'
import { lookupBarcode } from '../lib/lookup'
```

## 2. Add a "Scan" button next to the barcode field

In the product form HTML, locate the barcode input field. It will look roughly like:

```html
<input id="product-barcode" type="text" placeholder="Barcode" ... />
```

Replace that line (or wrap it) with a flex row that includes a scan button:

```html
<div class="flex gap-2">
  <input id="product-barcode" type="text" placeholder="Barcode" class="flex-1 ..." />
  <button
    type="button"
    id="scan-barcode-btn"
    class="px-3 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors text-sm"
  >
    Scan
  </button>
</div>
```

## 3. Wire up the click handler

After the form is rendered (inside the function that builds or renders the form), attach this handler:

```ts
const scanBtn = document.getElementById('scan-barcode-btn') as HTMLButtonElement | null
const barcodeInput = document.getElementById('product-barcode') as HTMLInputElement | null
const nameInput = document.getElementById('product-name') as HTMLInputElement | null
const unitInput = document.getElementById('product-unit') as HTMLInputElement | null
const notesInput = document.getElementById('product-notes') as HTMLTextAreaElement | null

scanBtn?.addEventListener('click', () => {
  openScanner(
    async (barcode) => {
      if (barcodeInput) barcodeInput.value = barcode

      const result = await lookupBarcode(barcode)
      if (!result) return

      // Only pre-fill fields that are currently empty
      if (nameInput && !nameInput.value) {
        nameInput.value = result.name
      }
      if (unitInput && result.unit && !unitInput.value) {
        unitInput.value = result.unit
      }
      if (notesInput && result.notes && !notesInput.value) {
        notesInput.value = result.notes
      }
    },
    () => {
      // User dismissed scanner — no action needed
    },
  )
})
```

## Notes

- The scanner auto-closes after a successful decode; no manual cleanup needed.
- `lookupBarcode` tries OpenFoodFacts first, then UPCitemdb. Both return `null` on failure — the handler guards against this.
- Pre-fill is intentionally non-destructive: existing field values are never overwritten.
