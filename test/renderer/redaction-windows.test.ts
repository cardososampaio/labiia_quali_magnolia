import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// A window that doesn't ask the main one what is marked writes the whole text
// without a word: every window that shows the project must ask.

const root = join(__dirname, '../../src/renderer')
/** The start screen and the update notice show nothing of a project. */
const NOTHING_TO_HIDE = ['welcome-entry.tsx', 'update-entry.tsx']

describe('every window of the project', () => {
  const entries = ['main.tsx', ...readdirSync(root).filter((f) => f.endsWith('-entry.tsx') && !NOTHING_TO_HIDE.includes(f))]

  it.each(entries)('%s takes the marks from the main window', (file) => {
    expect(readFileSync(join(root, file), 'utf8')).toMatch(/^installMaskWindows\(\)/m)
  })
})
