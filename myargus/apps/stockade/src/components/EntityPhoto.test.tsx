import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import EntityPhoto from './EntityPhoto'
import { getPrimaryAttachment } from '../lib/shared'

vi.mock('../lib/shared', () => ({ getPrimaryAttachment: vi.fn() }))

// Characterization tests: pin the per-row photo slot.

beforeEach(() => {
  vi.mocked(getPrimaryAttachment).mockReset()
})

afterEach(() => {
  cleanup()
})

describe('EntityPhoto', () => {
  it('shows the fallback children until a signed URL arrives, then the photo', async () => {
    vi.mocked(getPrimaryAttachment).mockResolvedValue('https://cdn.test/drill.jpg')
    render(<EntityPhoto entityType="item" entityId="item-1" alt="Drill"><span>no photo</span></EntityPhoto>)

    expect(screen.getByText('no photo')).toBeTruthy()
    const img = await screen.findByRole('img', { name: 'Drill' })
    expect(img.getAttribute('src')).toBe('https://cdn.test/drill.jpg')
    expect(screen.queryByText('no photo')).toBeNull()
    expect(getPrimaryAttachment).toHaveBeenCalledWith('item', 'item-1')
  })

  it('keeps the fallback when there is no primary attachment', async () => {
    vi.mocked(getPrimaryAttachment).mockResolvedValue(null)
    render(<EntityPhoto entityType="product" entityId="product-1" alt="Milk"><span>no photo</span></EntityPhoto>)

    await act(async () => {})
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('no photo')).toBeTruthy()
  })

  it('refetches when refreshKey changes', async () => {
    vi.mocked(getPrimaryAttachment).mockResolvedValueOnce('https://cdn.test/old.jpg').mockResolvedValueOnce('https://cdn.test/new.jpg')
    const { rerender } = render(<EntityPhoto entityType="item" entityId="item-1" alt="Drill" refreshKey={0} />)
    expect((await screen.findByRole('img')).getAttribute('src')).toBe('https://cdn.test/old.jpg')

    rerender(<EntityPhoto entityType="item" entityId="item-1" alt="Drill" refreshKey={1} />)

    await vi.waitFor(() => expect(screen.getByRole('img').getAttribute('src')).toBe('https://cdn.test/new.jpg'))
    expect(getPrimaryAttachment).toHaveBeenCalledTimes(2)
  })

  it('drops a late answer for an entity it no longer shows', async () => {
    let finishFirst: (url: string) => void = () => {}
    vi.mocked(getPrimaryAttachment)
      .mockReturnValueOnce(new Promise(resolve => { finishFirst = resolve }))
      .mockResolvedValueOnce('https://cdn.test/second.jpg')
    const { rerender } = render(<EntityPhoto entityType="item" entityId="item-1" alt="Drill" />)

    rerender(<EntityPhoto entityType="item" entityId="item-2" alt="Drill" />)
    expect((await screen.findByRole('img')).getAttribute('src')).toBe('https://cdn.test/second.jpg')
    await act(async () => finishFirst('https://cdn.test/first.jpg'))

    expect(screen.getByRole('img').getAttribute('src')).toBe('https://cdn.test/second.jpg')
  })

  it('uses the default thumbnail classes unless given its own', () => {
    vi.mocked(getPrimaryAttachment).mockReturnValue(new Promise(() => {}))
    const { container, rerender } = render(<EntityPhoto entityType="item" entityId="item-1" alt="Drill" />)
    expect((container.firstChild as HTMLElement).className).toContain('w-12 h-12')

    rerender(<EntityPhoto entityType="item" entityId="item-1" alt="Drill" className="custom" />)
    expect((container.firstChild as HTMLElement).className).toBe('custom')
  })
})
