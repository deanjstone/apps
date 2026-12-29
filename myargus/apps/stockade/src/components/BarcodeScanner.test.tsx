import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import BarcodeScanner from './BarcodeScanner'

const decodeFromVideoDevice = vi.fn()

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromVideoDevice = decodeFromVideoDevice
  },
}))

const settle = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 20))
})

afterEach(() => {
  cleanup()
  decodeFromVideoDevice.mockReset()
})

describe('BarcodeScanner', () => {
  it('fills the screen with the camera and keeps Cancel clear of the top-right curve', () => {
    decodeFromVideoDevice.mockReturnValue(new Promise(() => {}))
    render(<BarcodeScanner onScan={vi.fn()} onCancel={vi.fn()} />)

    const dialog = screen.getByRole('dialog', { name: 'Scan a barcode' })
    expect(dialog.className).toContain('inset-0')
    expect(dialog.querySelector('video')?.className).toMatch(/\bh-full\b.*\bw-full\b/)
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel.className).toContain('top-[max(1rem,var(--safe-t))]')
    expect(cancel.className).toContain('right-[max(1rem,var(--safe-r))]')
  })

  it('offers Close in the same corner when the camera cannot start', async () => {
    decodeFromVideoDevice.mockRejectedValue(new Error('no camera'))
    render(<BarcodeScanner onScan={vi.fn()} onCancel={vi.fn()} />)

    expect(await screen.findByText(/Unable to start the camera scanner/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close' }).className).toContain('right-[max(1rem,var(--safe-r))]')
  })

  it('shows the permission message when camera access is denied', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' })
    decodeFromVideoDevice.mockRejectedValue(denied)
    render(<BarcodeScanner onScan={vi.fn()} onCancel={vi.fn()} />)

    expect(await screen.findByText(/Camera permission denied/)).toBeTruthy()
  })

  it('never starts the camera when unmounted before the library resolves', async () => {
    render(<BarcodeScanner onScan={vi.fn()} onCancel={vi.fn()} />)
    cleanup()

    await settle()
    expect(decodeFromVideoDevice).not.toHaveBeenCalled()
  })

  it('stops the camera on arrival when unmounted while it starts', async () => {
    const stop = vi.fn()
    let resolveStart: (controls: { stop: () => void }) => void = () => {}
    decodeFromVideoDevice.mockReturnValue(new Promise((resolve) => { resolveStart = resolve }))
    render(<BarcodeScanner onScan={vi.fn()} onCancel={vi.fn()} />)

    await waitFor(() => expect(decodeFromVideoDevice).toHaveBeenCalledTimes(1))
    cleanup()
    expect(stop).not.toHaveBeenCalled()

    await act(async () => {
      resolveStart({ stop })
    })
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('calls onScan once for a scan and stops the camera', async () => {
    const stop = vi.fn()
    const onScan = vi.fn()
    decodeFromVideoDevice.mockImplementation((_device, _video, callback) => {
      callback({ getText: () => '4006381333931' })
      callback({ getText: () => '4006381333931' })
      return Promise.resolve({ stop })
    })
    render(<BarcodeScanner onScan={onScan} onCancel={vi.fn()} />)

    await waitFor(() => expect(onScan).toHaveBeenCalled())
    await settle()
    expect(onScan).toHaveBeenCalledTimes(1)
    expect(onScan).toHaveBeenCalledWith('4006381333931')
    expect(stop).toHaveBeenCalledTimes(1)
  })
})
