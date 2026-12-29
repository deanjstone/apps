import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import InstallPrompt from './InstallPrompt'

// Characterization tests: the install banner appears on the browser's install event, installs
// on request, and stays dismissed. issue moved it above the shell's tab bar.

function fireInstallEvent() {
  const prompt = vi.fn().mockResolvedValue(undefined)
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    platforms: ['web'],
    userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    prompt,
  })
  act(() => {
    window.dispatchEvent(event)
  })
  return { event, prompt }
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  cleanup()
})

describe('InstallPrompt', () => {
  it('shows nothing until the browser offers an install', () => {
    render(<InstallPrompt />)
    expect(screen.queryByRole('region', { name: 'Install Stockade' })).toBeNull()
  })

  it('offers the install and holds the browser prompt back', () => {
    render(<InstallPrompt />)

    const { event } = fireInstallEvent()

    expect(event.defaultPrevented).toBe(true)
    expect(screen.getByRole('region', { name: 'Install Stockade' })).toBeTruthy()
    expect(screen.getByText('Install Stockade for quick access')).toBeTruthy()
  })

  it('shows the browser prompt and hides the banner when Install is pressed', async () => {
    render(<InstallPrompt />)
    const { prompt } = fireInstallEvent()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Install' })))

    expect(prompt).toHaveBeenCalledOnce()
    expect(screen.queryByRole('region', { name: 'Install Stockade' })).toBeNull()
  })

  it('remembers a dismissal and does not offer again', () => {
    const first = render(<InstallPrompt />)
    fireInstallEvent()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss install prompt' }))

    expect(localStorage.getItem('pwa-prompt-dismissed')).toBe('1')
    expect(screen.queryByRole('region', { name: 'Install Stockade' })).toBeNull()
    first.unmount()
    render(<InstallPrompt />)
    fireInstallEvent()
    expect(screen.queryByRole('region', { name: 'Install Stockade' })).toBeNull()
  })

  it('sits in the page flow, not floating over the tab bar', () => {
    render(<InstallPrompt />)
    fireInstallEvent()

    const banner = screen.getByRole('region', { name: 'Install Stockade' })
    expect(banner.className).not.toMatch(/\b(?:fixed|sticky|absolute)\b/)
    expect(banner.className).not.toContain('bottom-')
  })
})
