// Times a spreadsheet of 25,000 rows (one text, five attributes) as a person
// meets it: the import assistant, the survey, the attribute grid and its
// filter, a search for a word, and saving. Each line is the time taken and
// the longest the window stopped responding meanwhile (see measure.js).
// large-sheet.after.js times reopening.

const ROWS = 25000

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const queries = (await t.module('stores/query-store')).useQueryStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const views = (await t.module('stores/survey-view-store')).useSurveyViewStore
  const undo = (await t.module('stores/undo-store')).useUndoStore
  const plain = location.origin + '/labiia/tabular-import/TabularImportQueue.tsx'
  const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.split('?')[0] === plain).pop()
  const { queueTabularImport } = await import(loaded ?? plain)

  let last = performance.now()
  let longest = 0
  setInterval(() => {
    const now = performance.now()
    longest = Math.max(longest, now - last - 20)
    last = now
  }, 20)
  async function measure(label, run) {
    await t.sleep(500)
    // Said first: a run cut short then shows where it was.
    t.log(`starting: ${label}`)
    longest = 0
    const start = performance.now()
    const ok = await run()
    const took = Math.round(performance.now() - start)
    await t.sleep(60)
    t.log(`TIME ${label}: ${took} ms, longest freeze ${Math.round(longest)} ms${ok === false ? ' (DID NOT FINISH)' : ''}`)
    t.check(label, ok !== false)
  }
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const wizard = () => document.querySelector('[aria-labelledby="tabular-import-title"]')
  const button = (label, root = wizard()) => [...(root?.querySelectorAll('button') ?? [])].find((b) => t.visible(b) && b.textContent.trim() === label)
  const has = (words) => wizard()?.textContent.includes(words)
  const step = async (n, ready) => {
    t.press(button('Continue'))
    return !!(await t.until(() => has(`Step ${n} of 4`) && ready(), 120000, 20))
  }

  const path = project.getState().filePath.replace(/[^\\/]+$/, 'large-sheet.csv')
  // Stands in for choosing the file in the dialog.
  await t.call('automation_grant', { path })
  await measure('read the file and open the assistant', async () => {
    const [file] = await window.api.readTextFiles([path])
    queueTabularImport(file)
    return !!(await t.until(() => button('Continue') && !button('Continue').disabled, 120000, 20))
  })
  await measure('assistant: Rows step', () => step(2, () => true))
  await measure('assistant: Columns step', () => step(3, () => wizard().querySelector('select')))
  await measure('assistant: Review step', () => step(4, () => has('records will be imported')))
  t.press([...wizard().querySelectorAll('input[name="lexical"]')][0])
  await t.until(() => !button('Import').disabled, 5000)
  undo.getState().clearHistory()
  await measure('import (until the assistant closes)', async () => {
    t.press(button('Import'))
    return !!(await t.until(() => !wizard(), 200000, 20))
  })
  await measure('save after the import', async () => !!(await t.until(() => !project.getState().isDirty, 200000, 20)))
  const survey = docs.getState().sources.find((s) => s.sourceType === 'survey' && s.name === 'large-sheet')
  t.check('25,000 respondents arrived', survey?.formatData.survey.respondents.length === ROWS, String(survey?.formatData.survey.respondents.length))

  await measure('undo the import', async () => {
    undo.getState().undo()
    return !docs.getState().sources.some((s) => s.guid === survey.guid)
  })
  await measure('redo the import', async () => {
    undo.getState().redo()
    return docs.getState().sources.some((s) => s.guid === survey.guid)
  })
  await measure('save after undo and redo', async () => !!(await t.until(() => !project.getState().isDirty, 200000, 20)))

  const viewer = () => document.body.textContent.includes('Row 1: ')
  await measure('open the survey', async () => {
    views.getState().setView(survey.guid, 'summary')
    docs.getState().viewDocument(survey.guid)
    return !!(await t.until(() => document.body.textContent.includes('Respondent 1'), 120000, 20))
  })
  await measure('open a question (25,000 answers)', async () => {
    views.getState().setView(survey.guid, 'question', survey.formatData.survey.questions[0].id)
    return !!(await t.until(viewer, 120000, 20))
  })

  const grid = () => document.querySelector('[aria-labelledby="labiia-attribute-grid-title"]')
  const gridRows = () => Number(grid()?.querySelector('[role="grid"]')?.getAttribute('aria-rowcount') ?? 0)
  const { openAttributeGrid } = await t.module('labiia/attributes/attribute-grid-store')
  await measure('open the attribute grid (documents)', async () => {
    openAttributeGrid()
    return !!(await t.until(() => grid() && gridRows() > 1, 120000, 20))
  })
  await measure('grid: show the 25,000 respondents', async () => {
    t.press(button('Respondents', grid()))
    const choose = await t.until(() => grid().querySelector('select[aria-label="Survey"]'), 60000, 20)
    set(choose, survey.guid)
    return !!(await t.until(() => gridRows() > ROWS, 120000, 20))
  })
  t.press(button('Filters', grid()))
  await t.sleep(500)
  const status = () => grid().querySelector('.labiia-grid-status').textContent
  const filter = (column) => grid().querySelector(`[aria-label="Filter by ${column}"]`)
  t.log('filters: ' + [...grid().querySelectorAll('.labiia-grid-filter')].map((f) => f.getAttribute('aria-label')).join(' / '))
  await measure('grid: filter by city', async () => {
    const all = status()
    set(filter('city'), 'Recife')
    return !!(await t.until(() => status() !== all, 120000, 20))
  })
  await measure('grid: type a name in the filter', async () => {
    const before = status()
    const name = filter('Name')
    for (const typed of ['1', '12', '123', '1234']) {
      set(name, typed)
      await t.sleep(30)
    }
    return !!(await t.until(() => status() !== before, 120000, 20))
  })
  t.log('after the filters: ' + status())
  t.press(button('Done', grid()))

  await measure('search for a word', async () => {
    queries.getState().setComplexQuery({ documentFilter: {}, codeCondition: { type: 'text', searchText: 'sunflower', wholeWord: true } })
    return !!(await t.until(() => { const s = queries.getState(); return s.isActive && !s.isLoading }, 200000, 20))
  })
  t.log(`  (${queries.getState().results.length} results)`)
  t.check('the word is found in the 50 rows that have it', queries.getState().results.length === 50, String(queries.getState().results.length))
  queries.getState().clearQuery()

  await measure('save (2 s wait + save)', async () => {
    project.getState().markDirty()
    await t.sleep(50)
    return !!(await t.until(() => !project.getState().isDirty, 200000, 20))
  })
}
