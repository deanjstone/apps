// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes, useOutletContext } from 'react-router-dom'
import { useEmbedProgress, type EmbedProgress } from '../hooks/useEmbedProgress'
import KnowledgeLayout from './KnowledgeLayout'

vi.mock('../hooks/useEmbedProgress', () => ({ useEmbedProgress: vi.fn(() => null) }))

const progressIs = (progress: EmbedProgress | null) => vi.mocked(useEmbedProgress).mockReturnValue(progress)

function ThemeProbe() {
  const theme = useOutletContext<{ resolvedMode: string }>()
  return <p>page body in {theme.resolvedMode} mode</p>
}

// The shell's layout route hands the theme choice down through its outlet.
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Outlet context={{ resolvedMode: 'dark' }} />}>
          <Route element={<KnowledgeLayout />}>
            <Route path="*" element={<ThemeProbe />} />
          </Route>
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => progressIs(null))
afterEach(cleanup)

describe('KnowledgeLayout', () => {
  it('renders the routed page and passes the shell theme choice through to it', () => {
    renderAt('/entities')
    expect(screen.getByText('page body in dark mode')).toBeInTheDocument()
  })

  it('lists every section, marking the one the path belongs to', () => {
    renderAt('/entities')
    const sections = within(screen.getByRole('navigation', { name: 'Knowledge sections' }))
    expect(sections.getAllByRole('link').map((link) => link.textContent)).toEqual(['Search', 'Entities', 'Live notes', 'Settings'])
    expect(sections.getByRole('link', { name: 'Entities' })).toHaveAttribute('aria-current', 'page')
  })

  it.each([
    ['/chat/claude:abc', 'Back to search', '/'],
    ['/entity/e1', 'Back to entities', '/entities'],
    ['/live-notes/n1', 'Back to live notes', '/live-notes'],
  ])('gives %s a back link to its parent', (path, label, href) => {
    renderAt(path)
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href)
  })

  it('has no back link on a top-level page', () => {
    renderAt('/live-notes')
    expect(screen.queryByRole('link', { name: /^Back/ })).not.toBeInTheDocument()
  })

  describe('model download banner', () => {
    it('shows nothing while no model is downloading', () => {
      renderAt('/')
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })

    it('shows nothing once the download has finished', () => {
      progressIs({ name: 'onnx/model.onnx', loaded: 100, total: 100 })
      renderAt('/')
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })

    it('shows the download while a model file is part-way down', () => {
      progressIs({ name: 'onnx/model.onnx', loaded: 25, total: 100 })
      renderAt('/')
      const strip = within(screen.getByRole('status'))
      expect(strip.getByText('Downloading AI model…')).toBeInTheDocument()
      expect(strip.getByText('25%')).toBeInTheDocument()
      expect(strip.getByText('model.onnx')).toBeInTheDocument()
    })
  })
})
