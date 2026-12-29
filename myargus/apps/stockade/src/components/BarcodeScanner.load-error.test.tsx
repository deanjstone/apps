import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import BarcodeScanner from './BarcodeScanner'

// In its own file so the fake library is fixed for the whole file. Swapping it with vi.doMock
// between tests races the component's dynamic import, and the real library can load instead.
vi.mock('@zxing/browser', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

afterEach(cleanup)

describe('BarcodeScanner when its library fails to load', () => {
  it('shows the reload message, not the camera message', async () => {
    render(<BarcodeScanner onScan={vi.fn()} onCancel={vi.fn()} />)

    expect(await screen.findByText("Couldn't load the scanner. Reload the page and try again.")).toBeTruthy()
    expect(screen.queryByText(/Unable to start the camera scanner/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
  })
})
