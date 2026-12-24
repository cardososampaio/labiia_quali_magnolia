// Query results as a table: what the grid shows is what gets exported, the
// passage opens from its row, and a text search can be read as a concordance.

async function spec(t) {
  // The program remembers how results were last looked at; this starts as a new user does.
  localStorage.removeItem('labiia.queryTable')
  dispatchEvent(new StorageEvent('storage', { key: 'labiia.queryTable', newValue: null }))
  const queries = (await t.module('stores/query-store')).useQueryStore
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const saved = []
  const save = window.api.labiiaExportTable
  window.api.labiiaExportTable = async (request) => {
    const result = await save(request)
    saved.push({ request, result })
    return result
  }
  const run = async (codeCondition) => {
    queries.getState().setComplexQuery({ documentFilter: {}, codeCondition })
    await t.until(() => { const s = queries.getState(); return s.isActive && !s.isLoading })
    await t.sleep(500)
    return queries.getState().results
  }
  const button = (label, root = document) => [...root.querySelectorAll('button')].find((b) => t.visible(b) && b.textContent.trim() === label)
  const grid = () => [...document.querySelectorAll('[role="grid"]')].find((g) => t.visible(g) && g.closest('.labiia-table-host'))
  const headings = () => [...grid().querySelectorAll('[role="columnheader"]')].map((h) => h.textContent.trim())
  const rows = () => [...grid().querySelectorAll('.labiia-grid-body-row')]

  const results = await run({ type: 'text', searchText: 'rent', wholeWord: true })
  t.press(button('Table'))
  t.check('the table opens in place of the list', !!(await t.until(grid)) && ![...document.querySelectorAll('.query-results-group-header')].some(t.visible))
  const count = Number(grid().getAttribute('aria-rowcount')) - 1
  t.check('it has a row for each result', count === results.length, `${count} rows, ${results.length} results`)
  t.log('columns: ' + headings().join(' | '))
  t.log('first row: ' + rows()[0].textContent)

  // Order by the document, then export: same rows, same order.
  t.press(grid().querySelectorAll('.labiia-grid-sort')[0])
  await t.sleep(300)
  for (const label of ['Excel (.xlsx)', 'Word (.docx)', 'CSV (.csv)']) {
    t.press([...document.querySelectorAll('.labiia-results-export button')].find(t.visible))
    const item = await t.until(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes(label)))
    const before = saved.length
    t.press(item)
    await t.until(() => saved.length > before, 15000)
    const file = saved[saved.length - 1]
    t.check(`${label} is written`, !!file?.result?.path && file.result.warnings.length === 0, file?.result?.path)
    if (file?.request.table) t.check(`${label} has every row`, file.request.table.rows.length === results.length)
  }

  // A row opens its document at the passage.
  const row = rows()[0]
  const name = row.querySelector('[role="gridcell"]').textContent
  t.dblclick(row.querySelector('[role="gridcell"]'))
  const opened = await t.until(() => docs.getState().sources.find((d) => d.guid === docs.getState().viewedDocumentGuid)?.name === name, 4000)
  t.check('double-clicking a row opens its document', !!opened, name)
  t.check('the table stays open after a row is opened', !!grid())

  // Concordance, ordered by the first word to the right.
  t.press(button('Concordance'))
  await t.sleep(300)
  const order = [...document.querySelectorAll('.labiia-grid-toolbar select')].find(t.visible)
  order.value = 'right:1'
  order.dispatchEvent(new Event('change', { bubbles: true }))
  await t.sleep(300)
  const cells = rows().map((r) => [...r.querySelectorAll('[role="gridcell"]')].map((c) => c.textContent))
  t.log('concordance: ' + JSON.stringify(cells.slice(0, 4)))
  const at = headings().slice(1).findIndex((h) => /after|right/i.test(h))
  const firstWords = cells.map((c) => (c[at].match(/[\p{L}\p{N}]+/u)?.[0] ?? '').toLowerCase()).filter(Boolean)
  t.check('the concordance is ordered by the first word to the right', at >= 0 && firstWords.every((w, i) => i === 0 || firstWords[i - 1].localeCompare(w) <= 0), firstWords.join(' '))

  // A query for codes has no concordance.
  await run({ type: 'any' })
  t.check('passages found by code offer no concordance', !button('Concordance') && rows().length > 0)
  t.press(button('List'))
  await t.sleep(300)
  t.check('the list comes back', !grid() && [...document.querySelectorAll('.query-results-group-header')].some(t.visible))
}
