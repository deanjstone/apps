// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'

// A loaded CI runner can take over a second to render a page's first list. The
// Testing Library default of 1000ms gave up on it: "Unable to find role="link"".
function SlowList() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 1_300)
    return () => clearTimeout(timer)
  }, [])
  return ready ? <a href="/threads">Open threads</a> : <p>loading</p>
}

it('waits past the Testing Library default for an element a slow runner renders late', async () => {
  render(<SlowList />)

  expect(await screen.findByRole('link', { name: 'Open threads' })).toBeInTheDocument()
})
