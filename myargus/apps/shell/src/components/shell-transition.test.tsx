import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { SWEEP, ShellTransitionProvider, TransitionLink } from './shell-transition'

// glimm draws on a WebGL canvas jsdom does not have, so its hook is replaced: the tests drive the
// sweep by hand and check what the shell does around it.
const sweep = vi.hoisted(() => vi.fn())
vi.mock('glimm/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('glimm/react')>()),
  GlimmProvider: ({ children }: { children: React.ReactNode }) => children,
  useGlimm: () => ({ sweep, defaults: {} }),
}))

type Navigate = () => void | Promise<void>

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ShellTransitionProvider>
        <TransitionLink to="/profile">Profile</TransitionLink>
        <TransitionLink to="/profile" target="_blank">
          Profile in a new tab
        </TransitionLink>
        <TransitionLink to="/">Home</TransitionLink>
        <Where />
      </ShellTransitionProvider>
    </MemoryRouter>,
  )
}

const where = () => screen.getByTestId('where').textContent

function setThemeTokens() {
  const style = document.documentElement.style
  style.setProperty('--primary', '#3355ff')
  style.setProperty('--chart-5', '#22aacc')
  style.setProperty('--chart-4', '#44ddaa')
}

function setReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduce && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  })
}

beforeEach(() => {
  sweep.mockReset()
  sweep.mockImplementation(() => ({ midpoint: Promise.resolve(), done: Promise.resolve(), cancel: () => {} }))
  setThemeTokens()
  setReducedMotion(false)
})

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia')
  for (const token of ['--primary', '--chart-5', '--chart-4']) document.documentElement.style.removeProperty(token)
})

describe('TransitionLink', () => {
  it('runs the navigation behind the sweep, so the old page stays until the midpoint', async () => {
    renderAt()
    await userEvent.click(screen.getByRole('link', { name: 'Profile' }))

    expect(sweep).toHaveBeenCalledOnce()
    expect(where()).toBe('/')

    const navigate = sweep.mock.calls[0][0] as Navigate
    await act(async () => {
      await navigate()
    })
    expect(where()).toBe('/profile')
  })

  it('sweeps with the theme colours and a midpoint inside the 200 ms press-to-paint budget', async () => {
    renderAt()
    await userEvent.click(screen.getByRole('link', { name: 'Profile' }))

    const options = sweep.mock.calls[0][1] as { palette: unknown; sweepMs: number; midpoint: number }
    expect(options.palette).toBeTruthy()
    expect(options).toMatchObject(SWEEP)
    // glimm eases the band out, so it reaches the midpoint sooner than this linear bound.
    expect(SWEEP.sweepMs * SWEEP.midpoint).toBeLessThan(200)
  })

  describe('plain cut', () => {
    it('on reduced motion: navigates at once and never starts a sweep', async () => {
      setReducedMotion(true)
      renderAt()
      await userEvent.click(screen.getByRole('link', { name: 'Profile' }))

      expect(sweep).not.toHaveBeenCalled()
      expect(where()).toBe('/profile')
    })

    it('without the theme tokens: navigates at once and never starts a sweep', async () => {
      for (const token of ['--primary', '--chart-5', '--chart-4']) document.documentElement.style.removeProperty(token)
      renderAt()
      await userEvent.click(screen.getByRole('link', { name: 'Profile' }))

      expect(sweep).not.toHaveBeenCalled()
      expect(where()).toBe('/profile')
    })
  })

  describe('leaves the browser to handle', () => {
    it('a click on the page already shown', async () => {
      renderAt('/profile')
      await userEvent.click(screen.getByRole('link', { name: 'Profile' }))

      expect(sweep).not.toHaveBeenCalled()
      expect(where()).toBe('/profile')
    })

    it('a modified click, which opens a new tab', async () => {
      renderAt()
      fireEvent.click(screen.getByRole('link', { name: 'Profile' }), { ctrlKey: true })

      expect(sweep).not.toHaveBeenCalled()
      expect(where()).toBe('/')
    })

    it('a link with its own target', async () => {
      renderAt()
      await userEvent.click(screen.getByRole('link', { name: 'Profile in a new tab' }))

      expect(sweep).not.toHaveBeenCalled()
      expect(where()).toBe('/')
    })
  })

  it('is a plain link outside the provider', async () => {
    render(
      <MemoryRouter>
        <TransitionLink to="/profile">Profile</TransitionLink>
        <Where />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('link', { name: 'Profile' }))

    expect(sweep).not.toHaveBeenCalled()
    expect(where()).toBe('/profile')
  })
})
