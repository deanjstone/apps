import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useThemePreference } from '@/hooks/use-theme-preference'
import ShellLayout from './ShellLayout'
import { sessionFor } from '../test/session'

// The shell's links and the pages' own links all go through the page transition.

const sweep = vi.hoisted(() => vi.fn())
vi.mock('glimm/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('glimm/react')>()),
  GlimmProvider: ({ children }: { children: React.ReactNode }) => children,
  useGlimm: () => ({ sweep, defaults: {} }),
}))
vi.mock('../lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))

function LayoutWithTheme() {
  const theme = useThemePreference()
  return <ShellLayout session={sessionFor('user-1')} theme={theme} />
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<LayoutWithTheme />}>
          <Route path="*" element={<p>page body</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

const tabBar = () => screen.getAllByRole('navigation', { name: 'Sections' }).find((nav) => nav.dataset.slot === 'app-shell-tabbar')!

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
  const style = document.documentElement.style
  style.setProperty('--primary', '#3355ff')
  style.setProperty('--chart-5', '#22aacc')
  style.setProperty('--chart-4', '#44ddaa')
  setReducedMotion(false)
})

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia')
  for (const token of ['--primary', '--chart-5', '--chart-4']) document.documentElement.style.removeProperty(token)
  localStorage.clear()
})

describe('ShellLayout page transition', () => {
  it('sweeps from a tab-bar link', async () => {
    renderAt('/')
    await userEvent.click(within(tabBar()).getByRole('link', { name: 'Briefings' }))
    expect(sweep).toHaveBeenCalledOnce()
  })

  it('cuts straight to the page on reduced motion, with the tab following', async () => {
    setReducedMotion(true)
    renderAt('/')
    await userEvent.click(within(tabBar()).getByRole('link', { name: 'Briefings' }))
    expect(sweep).not.toHaveBeenCalled()
    expect(within(tabBar()).getByRole('link', { name: 'Briefings' })).toHaveAttribute('aria-current', 'page')
  })
})
