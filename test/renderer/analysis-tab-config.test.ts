import { beforeEach, describe, expect, it } from 'vitest'
import { useAnalysisTabsStore } from '../../src/renderer/stores/analysis-tabs-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'

describe('the settings an analysis tab keeps in the project', () => {
  const config = () => ({ measure: 'cosine', selectedCodes: ['A', 'B'], docFilter: { excluded: [] } })
  const tabs = () => useAnalysisTabsStore.getState()
  const edited = () => useProjectStore.getState().isDirty
  beforeEach(() => {
    tabs().add('tab', { toolType: 'coding-clusters', title: 'Agrupamento', config: config(), poppedOut: false })
    useProjectStore.getState().markClean()
  })

  it('are no edit when a reopened tab gives back the same ones', () => {
    tabs().setConfig('tab', config())
    expect(edited()).toBe(false)
  })

  it('are an edit, and are kept, when something in them changed', () => {
    tabs().setConfig('tab', { ...config(), selectedCodes: ['A'] })
    expect(edited()).toBe(true)
    expect(tabs().instances.tab.config).toMatchObject({ selectedCodes: ['A'] })
  })
})
