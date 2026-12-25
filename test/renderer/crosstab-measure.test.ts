import { describe, it, expect, beforeEach, vi } from 'vitest'
import { measureOf, reportAsPresence } from '../../src/renderer/labiia/crosstab-measure'
import { renderAnalysisItemHtml } from '../../src/renderer/components/Analysis/report-analysis'
import { focusGroup, openProject } from './fixtures/projects'

// The report's module reaches screens that ask the window about its platform.
vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

// A table read as presence and saved must not come back as counts: the
// numbers would change without the researcher having changed anything.

const saved = (measure?: string) => ({
  guid: 'CID', toolType: 'codes-in-documents', name: 'Cruzamento',
  config: { codeGuids: ['X'], groupBy: [], docFilter: {}, ...(measure ? { measure } : {}) }
})
/** The numbers of the row of code X: F1, F2 and Total. */
const row = (options: { binary?: boolean } = {}): string[] => {
  const html = renderAnalysisItemHtml({ id: 'I', kind: 'analysis', toolType: 'codes-in-documents', refGuid: 'CID', options } as never, 'a')
  const body = html.slice(html.indexOf('Acesso'))
  return [...body.slice(0, body.indexOf('</tr>')).matchAll(/<td class="(?:cell|totalcell)[^"]*">(?:<div class="cw">)?(\d+)/g)].map((m) => m[1])
}

describe('the measure of Codes in Documents', () => {
  beforeEach(() => openProject(focusGroup()))

  it('is references in an analysis saved before it was kept, or with one it does not know', () => {
    expect(measureOf(undefined)).toBe('references')
    expect(measureOf({})).toBe('references')
    expect(measureOf({ measure: 'later' })).toBe('references')
    expect(measureOf({ measure: 'presence' })).toBe('presence')
  })

  it('is what the report shows', () => {
    openProject(focusGroup(), [saved()])
    expect(row()).toEqual(['2', '1', '3'])
    openProject(focusGroup(), [saved('presence')])
    expect(row()).toEqual(['1', '1', '2'])
  })

  it('gives way to the choice made on the item of the report, either way', () => {
    openProject(focusGroup(), [saved('presence')])
    expect(row({ binary: false })).toEqual(['2', '1', '3'])
    openProject(focusGroup(), [saved()])
    expect(row({ binary: true })).toEqual(['1', '1', '2'])
    expect(reportAsPresence({ measure: 'presence' }, { binary: false })).toBe(false)
  })
})
