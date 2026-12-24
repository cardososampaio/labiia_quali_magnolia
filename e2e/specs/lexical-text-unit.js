// A lexical analysis says what one text is: a spreadsheet read by row gives
// a text for each row that has one, read whole it gives one text, and the
// corpus exported for IRaMuTeQ has exactly the texts that were counted, with
// their variables. Nothing is run, so R is not needed.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const undo = (await t.module('stores/undo-store')).useUndoStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const reader = await t.module('labiia/tabular-import/reader')
  const model = await t.module('labiia/tabular-import/model')
  const { commitImport } = await t.module('labiia/tabular-import/commit')
  const exportTable = window.api.labiiaExportTable

  // A spreadsheet of 6 rows, one of them without text, read by row.
  const lines = [
    'id,name,answer,city',
    '1,Ana,"The queue at the health centre was long but the staff were kind.",Recife',
    '2,Bia,"I could not book an appointment by telephone at any time.",São Paulo',
    '3,Caio,"The new address was never announced to the older residents.",Recife',
    '4,Davi,,São Paulo',
    '5,Eva,"The nurse explained everything calmly and answered my questions.",Recife',
    '6,Fia,"Medicine is often missing from the pharmacy during the week.",São Paulo'
  ]
  const written = (await exportTable({ format: 'csv', table: null, csv: lines.join('\r\n'), defaultName: 'clinic' })).path
  // Stands in for choosing a file in the dialog.
  await t.call('automation_grant', { path: written })
  const [file] = await window.api.readTextFiles([written])
  const read = await reader.readTable(file.sheetToken, {})
  const grid = model.toGrid(read.rows, 1, 'csv')
  const plan = { target: 'records', name: 'Clinic', columns: model.profileColumns(grid, 'en', 'table'), locale: { decimal: '.', dateOrder: 'mdy' }, duplicates: 'add' }
  const done = commitImport(model.applyPlan(grid, plan), plan, { lexicalUnit: 'row', csv: reader.toCsv([...grid.headerRows, ...grid.rows]) })
  await reader.releaseTable(file.sheetToken)
  const guid = done?.sourceGuids[0]
  t.check('the spreadsheet is in the project', !!docs.getState().sources.find((s) => s.guid === guid && s.sourceType === 'survey'))
  t.check('it is saved', !!(await t.until(() => !project.getState().isDirty, 30000)))

  const panel = () => [...document.querySelectorAll('.lex-tab')].find(t.visible)
  const count = () => Number(panel()?.querySelector('.lex-unit-field [role="status"]')?.textContent.match(/(\d+) texts? go/)?.[1] ?? -1)
  const status = () => panel()?.querySelector('.lex-unit-field [role="status"]')?.textContent ?? ''
  const choice = () => panel().querySelector('select[aria-label="Text unit of Clinic"]')
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }

  const tab = [...document.querySelectorAll('.ribbon-tab')].find((b) => b.textContent.trim() === 'Lexical analyses')
  t.press(tab)
  const cloud = await t.until(() => [...document.querySelectorAll('.ribbon-btn')].find((b) => /^word cloud$/i.test(b.querySelector('.ribbon-label')?.textContent.trim() ?? '')), 3000)
  t.check('the ribbon offers the word cloud', !!cloud, [...document.querySelectorAll('.ribbon-label')].map((l) => l.textContent).join(', '))
  t.press(cloud)
  t.check('the analysis opens', !!(await t.until(() => panel() && choice(), 15000)))
  await t.sleep(800)

  const unit = [...panel().querySelectorAll('button')].filter((b) => ['Document', 'Respondent (spreadsheet row)', 'Code'].includes(b.textContent.trim())).map((b) => b.textContent.trim())
  t.check('"Text unit" offers document, respondent and code', panel().textContent.includes('Text unit') && unit.length === 3, unit.join(', '))
  t.check('the spreadsheet says how many rows it has', panel().textContent.includes('6 rows'))
  t.check('it follows the project: each row a text', choice().value === 'row')
  const byRow = count()
  t.check('the row without text is told of', /1 row without text is left out/.test(status()), status())

  undo.getState().clearHistory()
  set(choice(), 'whole')
  await t.sleep(900)
  const whole = count()
  t.check('read whole, its 5 texts become 1', byRow - whole === 4, `${byRow} by row, ${whole} whole`)
  t.check('the project keeps the new choice', state.getState().data.tables[guid]?.lexicalUnit === 'whole')
  t.check('with no row left out', !status().includes('left out'), status())
  t.check('changing it is one Undo step', undo.getState().undoStack.length === 1, String(undo.getState().undoStack.length))
  undo.getState().undo()
  await t.sleep(900)
  t.check('Undo brings the rows back', choice().value === 'row' && count() === byRow, `${choice().value} ${count()}`)

  // ── The corpus for IRaMuTeQ ──
  let saved = null
  const exportCorpus = window.api.labiiaExportCorpus
  window.api.labiiaExportCorpus = async (content, name) => {
    saved = { content, path: await exportCorpus(content, name) }
    return saved.path
  }
  const button = [...panel().querySelectorAll('button')].find((b) => b.textContent.trim() === 'Export corpus (IRaMuTeQ)…')
  t.check('the corpus can be exported', !!button && !button.disabled)
  t.press(button)
  t.check('the file is written', !!(await t.until(() => saved?.path, 15000)), saved?.path)
  t.check('the tab says where', !!(await t.until(() => panel().textContent.includes('Corpus saved to'), 5000)))
  await t.call('automation_grant', { path: saved.path })
  const [back] = await window.api.readTextFiles([saved.path])
  if (back.sheetToken) await reader.releaseTable(back.sheetToken)
  const content = back.content ?? ''
  const starred = content.split('\n').filter((l) => l.startsWith('****'))
  t.check('it is read back as a corpus', !back.error && !!back.sheetToken, back.error)
  t.check('one "****" line for each text counted', starred.length === byRow, `${starred.length} lines, ${byRow} texts`)
  t.check('it starts with no byte-order mark', saved.content.startsWith('****'))
  t.check('each row carries its variables', starred.filter((l) => l.includes('*city_recife')).length === 3 && starred.filter((l) => l.includes('*city_saopaulo')).length === 2, starred.slice(-6).join(' // '))
  t.check('and the texts', content.includes('The new address was never announced to the older residents.'))
  t.log('a line: ' + starred.find((l) => l.includes('*city_recife')))
}
