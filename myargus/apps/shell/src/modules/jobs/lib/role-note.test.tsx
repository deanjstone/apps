import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { RoleNote, safeHref, stripFrontmatter } from './role-note'
import { NOTE } from '../fixtures'

describe('stripFrontmatter', () => {
  it('removes a leading frontmatter block', () => {
    expect(stripFrontmatter('---\na: 1\n---\n\n# T\n')).toBe('\n# T\n')
  })

  it('leaves a note with no frontmatter alone', () => {
    expect(stripFrontmatter('# T\n')).toBe('# T\n')
  })

  it('leaves a horizontal rule that is not at the top', () => {
    expect(stripFrontmatter('text\n---\nmore\n---\n')).toBe('text\n---\nmore\n---\n')
  })
})

describe('safeHref', () => {
  it('allows web links only', () => {
    expect(safeHref('https://example.com/a')).toBe('https://example.com/a')
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('data:text/html,x')).toBeNull()
    expect(safeHref('not a url')).toBeNull()
  })
})

describe('RoleNote', () => {
  it('renders the fit section, lists and bold text; drops frontmatter and the duplicate title', () => {
    render(<RoleNote source={NOTE} />)
    expect(screen.queryByText(/work\/job-discovery/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'ICT Support Manager: Service Desk' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Fit: 4/5' })).toBeInTheDocument()
    expect(screen.getByText('Strongest matches').tagName).toBe('STRONG')
    expect(screen.getByText('Ran a 40-seat service desk').tagName).toBe('LI')
  })

  it('opens external links in a new tab', () => {
    render(<RoleNote source={NOTE} />)
    const link = screen.getByRole('link', { name: 'Listing' })
    expect(link).toHaveAttribute('href', 'https://jobs.example.invalid/s/job-details?Id=a05000000000000002')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('folds the quoted listing callout under its title', () => {
    render(<RoleNote source={NOTE} />)
    const details = screen.getByText('Listing', { selector: 'summary' }).closest('details')!
    expect(details).not.toHaveAttribute('open')
    expect(within(details).getByText('Lead the service desk.')).toBeInTheDocument()
  })

  it('never turns text into markup or an unsafe link', () => {
    const { container } = render(<RoleNote source={'<img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1)) and [ok](https://example.com)'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.queryByRole('link', { name: 'bad' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ok' })).toBeInTheDocument()
  })

  it('renders fenced code and a plain blockquote', () => {
    const { container } = render(<RoleNote source={'```\nconst a = 1\n```\n\n> quoted line'} />)
    expect(container.querySelector('pre')?.textContent).toBe('const a = 1')
    expect(container.querySelector('blockquote')?.textContent).toBe('quoted line')
  })

  it('renders nothing for an empty note', () => {
    const { container } = render(<RoleNote source="" />)
    expect(container).toBeEmptyDOMElement()
  })
})
