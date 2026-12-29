import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Markdown } from './markdown'

describe('Markdown', () => {
  it('renders headings two levels down, so the page keeps h1 and h2', () => {
    render(<Markdown source={'# One\n\n## Two'} />)

    expect(screen.getByRole('heading', { level: 3, name: 'One' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 4, name: 'Two' })).toBeInTheDocument()
  })

  it('renders paragraphs and bullet lists', () => {
    render(<Markdown source={'A paragraph.\n\n- first\n- second\n'} />)

    expect(screen.getByText('A paragraph.')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['first', 'second'])
  })

  it('renders numbered lists as an ordered list', () => {
    render(<Markdown source={'1. one\n2. two'} />)

    expect(screen.getByRole('list').tagName).toBe('OL')
  })

  it('renders bold, inline code and http(s) links', () => {
    render(<Markdown source={'**bold** and `code` and [a post](https://example.com/post)'} />)

    expect(screen.getByText('bold').tagName).toBe('STRONG')
    expect(screen.getByText('code').tagName).toBe('CODE')
    const link = screen.getByRole('link', { name: 'a post' })
    expect(link).toHaveAttribute('href', 'https://example.com/post')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('shows markup as text instead of executing it', () => {
    const { container } = render(<Markdown source={'<script>window.__xss = 1</script> <img src=x onerror="1">'} />)

    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('<script>')
  })

  it('does not link a javascript: URL', () => {
    render(<Markdown source={'[click](javascript:alert(1))'} />)

    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText(/click/)).toBeInTheDocument()
  })

  it('renders a fenced code block verbatim', () => {
    const { container } = render(<Markdown source={'```\nconst a = **1**\n```'} />)

    expect(container.querySelector('pre')?.textContent).toBe('const a = **1**')
  })

  it('renders nothing for an empty string', () => {
    const { container } = render(<Markdown source="" />)

    expect(container).toBeEmptyDOMElement()
  })
})
