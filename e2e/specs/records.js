// Extraction records, as a person uses them: a record type made on the way to
// the first record, records made from selected passages, evidence from
// another document, "not stated" and "does not apply", the panel, the reader,
// the table (editing, pasting, going to the evidence, exporting) and merging.
// Records never appear among the codes. records.after.js reopens the project.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const queries = (await t.module('stores/query-store')).useQueryStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const { t: tr, i18n } = await t.module('i18n/index')
  // What a person of the interface's language types.
  const pt = i18n.language !== 'en'
  const typed = { date: pt ? '03/05/2024' : '05/03/2024', number: pt ? '3,5' : '3.5' }

  const shot = async (name) => { if (!window.__shots) return; await t.sleep(700); t.log('SHOT ' + name); await t.sleep(2500) }
  const both = async (name) => {
    if (!window.__shots) return
    await shot(name)
    document.documentElement.setAttribute('data-theme', 'windows-dark')
    await shot(name + '-dark')
    document.documentElement.setAttribute('data-theme', 'windows')
  }
  const all = (sel, root = document) => [...root.querySelectorAll(sel)]
  const shown = (sel, root = document) => all(sel, root).filter((e) => e.getClientRects().length > 0)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label, root = document) => shown('button', root).find((b) => text(b) === label)
  const dialog = () => shown('[role="dialog"]:not(.labiia-record-form)').pop()
  const form = () => shown('.labiia-record-form')[0]
  const set = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  }
  /** Fills in as a person does: focus, type, leave the field. */
  // A window the test runs in may not have the system's focus, and then the
  // page is told nothing on leaving a field: say it as the browser would.
  const fill = async (el, value) => {
    el.focus()
    set(el, value)
    await t.sleep(80)
    el.blur()
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    await t.sleep(120)
  }
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
  const undoRedo = async (redo) => { key(document.body, 'z', { code: 'KeyZ', ctrlKey: true, shiftKey: !!redo }); await t.sleep(700) }
  const records = () => state.getState().data.records
  const type = () => state.getState().data.recordTypes[0]
  const fieldGuid = (name) => type().fields.find((f) => f.name === name).guid
  const value = (record, name) => record?.values[fieldGuid(name)]
  const docByName = (name) => docs.getState().sources.find((s) => s.name === name)

  await t.call('automation_set_size', { width: 1366, height: 768 })
  await t.sleep(500)

  const openDocument = async (name) => {
    const item = shown('[data-document-guid][role="treeitem"]').find((e) => text(e).startsWith(name))
    t.dblclick(item)
    if (!(await t.until(() => docs.getState().viewedDocumentGuid === docByName(name).guid && shown('.text-document')[0], 8000))) throw new Error(`${name} did not open: ${item?.outerHTML.slice(0, 200)}`)
    await t.sleep(400)
  }
  /** Selects `phrase` in the document on screen, as dragging over it does. */
  const select = async (phrase) => {
    const view = shown('.text-document')[0]
    const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT)
    const nodes = []
    let whole = ''
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.parentElement.closest('[data-cpoffset]')) continue
      nodes.push({ n, at: whole.length })
      whole += n.nodeValue
    }
    const from = whole.indexOf(phrase)
    if (from < 0) throw new Error(`"${phrase}" is not on screen`)
    const point = (i) => { const found = nodes.filter((x) => x.at <= i).pop(); return [found.n, i - found.at] }
    const [a, ao] = point(from)
    const [b, bo] = point(from + phrase.length - 1)
    window.getSelection().setBaseAndExtent(a, ao, b, bo + 1)
    b.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    await t.sleep(300)
    return b.parentElement
  }
  const menuAt = async (el, label) => {
    const r = window.getSelection().getRangeAt(0).getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 10, clientY: r.top + 5 }))
    const item = await t.until(() => shown('.context-menu .context-menu-item').find((e) => text(e) === label), 3000)
    if (!item) throw new Error(`no "${label}" in the menu: ${shown('.context-menu-item').map(text).join(' | ')}`)
    return item
  }
  const field = (name) => all('.labiia-records-value', form()).find((v) => text(v.querySelector('.labiia-records-fieldname')) === name)
  const states = (name, which) => button(tr(`labiia.records.state.${which}`), field(name))

  // ── A type, on the way to the first record ──────────────────────────
  await openDocument('Interview - Ana.txt')
  let at = await select('I work two jobs to cover the rent')
  const item = await menuAt(at, tr('labiia.records.reader.new'))
  await shot('reader-menu-new-record')
  t.press(item)
  const typeDialog = await t.until(() => dialog()?.querySelector('.labiia-records-fields') && dialog(), 8000)
  t.check('with no record type, making one comes first', !!typeDialog)
  const name = typeDialog.querySelector('input[type="text"]')
  t.check('the keyboard is on the name of the type', document.activeElement === name)
  set(name, 'Barrier')
  set(typeDialog.querySelector('textarea'), 'What gets in the way of studying')
  const rowsOfType = () => all('.labiia-records-field', typeDialog)
  const addField = async (i, label, kind, options) => {
    if (rowsOfType().length <= i) { t.press(button(tr('labiia.records.type.addField'), typeDialog)); await t.sleep(150) }
    const row = rowsOfType()[i]
    set(row.querySelector(`input[aria-label="${tr('labiia.records.type.fieldName', { number: i + 1 })}"]`), label)
    set(row.querySelector('select'), kind)
    await t.sleep(120)
    if (options) set(rowsOfType()[i].querySelector('textarea'), options)
    await t.sleep(80)
  }
  await addField(0, 'Kind', 'list', 'Money\nTime\nHealth')
  await addField(1, 'Since', 'date')
  await addField(2, 'Intensity', 'numeric')
  await addField(3, 'Summary', 'longtext')
  await both('record-type')
  t.press(button(tr('common.create'), typeDialog))
  const first = await t.until(form, 8000)
  t.check('the type is made, and the record asked for opens', !!first && type()?.fields.length === 4, JSON.stringify(type()?.fields.map((f) => f.type)))
  t.check('with the selected passage as its evidence', text(first).includes('I work two jobs to cover the rent'), text(first).slice(0, 200))
  t.check('the Records panel appears with the first type', !!(await t.until(() => shown('.labiia-records')[0], 3000)))

  set(field('Kind').querySelector('select'), 'Money')
  await t.sleep(100)
  await fill(field('Since').querySelector('input'), 'soon')
  t.check('a date that is none is said, and nothing is created', text(field('Since')).includes(tr('labiia.records.value.badDate', { value: 'soon' })) && button(tr('labiia.records.form.create'), form()).disabled, text(field('Since')))
  await fill(field('Since').querySelector('input'), typed.date)
  await fill(field('Intensity').querySelector('input'), typed.number)
  await fill(field('Summary').querySelector('textarea'), 'Two jobs leave no time.')
  await both('record-form-new')
  t.press(button(tr('labiia.records.form.create'), form()))
  await t.until(() => records().length === 1, 5000)
  const ana = records()[0]
  t.check('the record holds what was typed, in the stored form',
    value(ana, 'Since')?.values?.[0] === '2024-05-03' && value(ana, 'Intensity')?.values?.[0] === '3.5' && value(ana, 'Kind')?.values?.[0] === 'Money',
    JSON.stringify(ana?.values))
  t.check('it is about the document of its evidence', ana.about?.kind === 'document' && ana.about.sourceGuid === docByName('Interview - Ana.txt').guid, JSON.stringify(ana.about))
  t.check('the evidence is marked in the document', ana.evidence.length === 1 && !!ana.evidence[0].selectionGuid && docByName('Interview - Ana.txt').selections.some((s) => s.guid === ana.evidence[0].selectionGuid))

  // ── Evidence from another document, with the form open ──────────────
  await openDocument('Interview - Ben.txt')
  t.check('the form stays open beside another document', !!form())
  await select('I skip meals at the end of the month')
  const add = button(tr('labiia.records.form.addSelected'), form())
  t.check('the form offers to add the selected passage', !!add && !add.disabled)
  t.press(add)
  await t.until(() => records()[0].evidence.length === 2, 3000)
  t.check('evidence of a second document', records()[0].evidence.length === 2 && records()[0].evidence[1].sourceGuid === docByName('Interview - Ben.txt').guid)
  await both('record-form-two-evidences')
  await undoRedo(false)
  t.check('one Ctrl+Z takes the second passage out', records()[0].evidence.length === 1)
  await undoRedo(true)
  t.check('and Redo puts it back', records()[0].evidence.length === 2)
  form().focus()
  key(form(), 'Escape')
  await t.sleep(300)
  t.check('Escape closes the form', !form())

  // ── "Not stated" and "does not apply" ───────────────────────────────
  await openDocument('Interview - Chen.txt')
  at = await select('the fees are very high')
  t.press(await menuAt(at, tr('labiia.records.reader.newOf', { type: 'Barrier' })))
  await t.until(form, 5000)
  set(field('Kind').querySelector('select'), 'Time')
  await t.sleep(100)
  t.press(states('Since', 'missing'))
  t.press(states('Intensity', 'notApplicable'))
  await t.sleep(200)
  t.check('the two answers are pressed, and take the field’s place',
    states('Since', 'missing').getAttribute('aria-pressed') === 'true' && states('Intensity', 'notApplicable').getAttribute('aria-pressed') === 'true' && !field('Since').querySelector('input'))
  await both('record-form-absent')
  t.press(button(tr('labiia.records.form.create'), form()))
  await t.until(() => records().length === 2, 5000)
  t.check('"not stated" and "does not apply" are stored as themselves',
    value(records()[1], 'Since')?.state === 'missing' && value(records()[1], 'Intensity')?.state === 'notApplicable' && value(records()[1], 'Summary') === undefined,
    JSON.stringify(records()[1].values))
  t.press(shown('.panel-header-close', form())[0])
  await t.sleep(300)

  await openDocument('Interview - Dee.txt')
  at = await select('Paying for childcare and books')
  t.press(await menuAt(at, tr('labiia.records.reader.newOf', { type: 'Barrier' })))
  await t.until(form, 5000)
  set(field('Kind').querySelector('select'), 'Money')
  await t.sleep(100)
  t.press(button(tr('labiia.records.form.create'), form()))
  await t.until(() => records().length === 3, 5000)
  t.press(shown('.panel-header-close', form())[0])
  await t.sleep(300)
  at = await select('the mature students meet each Friday')
  t.press(await menuAt(at, tr('labiia.records.reader.add')))
  const picker = await t.until(() => shown('.labiia-record-picker')[0], 5000)
  t.check('a passage can be given to a record that exists, chosen from a list', !!picker && shown('[data-record-row]', picker).length === 3, String(shown('[data-record-row]', picker).length))
  t.check('the record of this document comes first, with the keyboard', document.activeElement === shown('[data-record-row]', picker)[0])
  await both('record-picker')
  t.press(shown('[data-record-row]', picker)[0])
  await t.until(() => records()[2].evidence.length === 2, 3000)
  t.check('the passage joins the record', records()[2].evidence.length === 2 && !shown('.labiia-record-picker').length)

  // ── The reader ──────────────────────────────────────────────────────
  await openDocument('Interview - Ana.txt')
  const marks = shown('[data-record-chip]')
  t.check('evidence is marked beside the text', marks.length === 1, String(marks.length))
  t.press(marks[0])
  const card = await t.until(() => shown('.labiia-record-card')[0], 3000)
  t.check('the mark opens a card with what the record says', !!card && card.contains(document.activeElement) && text(card).includes('Money') && text(card).includes('Two jobs'), text(card))
  await both('record-card')
  key(card, 'Escape')
  await t.sleep(300)
  t.check('Escape closes the card, back on the mark', !shown('.labiia-record-card').length && document.activeElement === shown('[data-record-chip]')[0])

  // ── The panel ───────────────────────────────────────────────────────
  const panel = shown('.labiia-records')[0]
  const tree = panel.querySelector('[role="tree"]')
  const items = () => shown('[role="treeitem"]', tree)
  t.check('the panel lists the type and its three records', items().length === 4, items().map(text).join(' | '))
  await both('records-panel')
  tree.focus()
  key(tree, 'Home')
  await t.sleep(100)
  key(tree, 'ArrowDown')
  await t.sleep(100)
  key(tree, 'Enter')
  const fromPanel = await t.until(form, 3000)
  t.check('arrows and Enter open a record from the panel', !!fromPanel)
  key(form(), 'Escape')
  await t.sleep(300)
  t.check('and Escape gives the keyboard back to the list', !form() && document.activeElement === tree, document.activeElement?.className)

  // ── The table ───────────────────────────────────────────────────────
  t.press(panel.querySelector(`button[aria-label="${tr('labiia.records.panel.table')}"]`))
  let table = await t.until(() => dialog()?.querySelector('[role="grid"]') && dialog(), 8000)
  const grid = () => table.querySelector('[role="grid"]')
  const headers = () => all('[role="columnheader"]', grid())
  const column = (label) => headers().find((h) => text(h) === label)?.getAttribute('aria-colindex')
  const gridRows = () => all('.labiia-grid-body-row', grid())
  const rowOf = (who) => gridRows().find((r) => text(r).includes(who))
  const cell = (who, label) => rowOf(who)?.querySelector(`[role="gridcell"][aria-colindex="${column(label)}"]`)
  t.check('the table has a row for each record', gridRows().length === 3, gridRows().map(text).join(' | '))
  t.log('table headers: ' + headers().map(text).join(' | '))
  t.check('not stated, does not apply and empty read differently',
    text(cell('Chen', 'Since')) === tr('labiia.records.state.missing') && text(cell('Chen', 'Intensity')) === tr('labiia.records.state.notApplicable') && text(cell('Chen', 'Summary')) === '',
    `${text(cell('Chen', 'Since'))} / ${text(cell('Chen', 'Intensity'))} / "${text(cell('Chen', 'Summary'))}"`)
  await both('records-table')

  // Editing the type from the table, and leaving each layer with Escape.
  t.press(button(tr('labiia.records.table.editType'), table))
  const typeAgain = await t.until(() => { const d = dialog(); return d?.querySelector('.labiia-records-fields') ? d : null }, 5000)
  t.check('the table opens its type, with the four fields', !!typeAgain && all('.labiia-records-field', typeAgain).length === 4)
  await shot('record-type-edit')
  key(document.activeElement, 'Escape')
  await t.sleep(400)
  t.check('Escape closes the type and leaves the table', dialog() === table && !table.querySelector('.labiia-records-fields'))
  key(grid(), 'Escape')
  await t.sleep(400)
  t.check('Escape closes the table', !dialog())
  t.press(panel.querySelector(`button[aria-label="${tr('labiia.records.panel.table')}"]`))
  table = await t.until(() => dialog()?.querySelector('[role="grid"]') && dialog(), 8000)

  const down = (el) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  down(cell('Chen', 'Summary'))
  await t.sleep(150)
  key(grid(), 'F')
  const editor = await t.until(() => cell('Chen', 'Summary')?.querySelector('input, textarea'), 3000)
  t.check('typing on a cell starts editing it', !!editor && editor.value === 'F', editor?.value)
  set(editor, 'Fees and rent')
  await t.sleep(150)
  await shot('records-table-editing')
  key(editor, 'Enter')
  await t.sleep(400)
  t.check('Enter saves the cell', value(records()[1], 'Summary')?.values?.[0] === 'Fees and rent', JSON.stringify(value(records()[1], 'Summary')))

  // Paste a block of two cells, as copied from a spreadsheet.
  const before = JSON.stringify(records().map((r) => r.values))
  const order = gridRows().map((r) => text(r))
  const top = order.findIndex((x) => x.includes('Chen'))
  const targets = [top, top + 1].map((i) => text(gridRows()[i]))
  down(cell('Chen', 'Intensity'))
  await t.sleep(150)
  const data = new DataTransfer()
  data.setData('text/plain', pt ? '7,5\n2' : '7.5\n2')
  document.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  await t.sleep(400)
  const changed = records().filter((r) => ['7.5', '2'].includes(value(r, 'Intensity')?.values?.[0])).length
  t.check('pasting fills the two cells', changed === 2, `${changed} of ${targets.join(' // ')}`)
  await shot('records-table-pasted')
  await undoRedo(false)
  t.check('one Ctrl+Z takes the paste back', JSON.stringify(records().map((r) => r.values)) === before)

  // Export what is on screen.
  const exported = []
  const save = window.api.labiiaExportTable
  window.api.labiiaExportTable = async (request) => { const result = await save(request); exported.push({ request, result }); return result }
  for (const label of ['CSV (.csv)', 'Excel (.xlsx)', 'Word (.docx)']) {
    t.press(shown('button', table).find((b) => text(b).startsWith(tr('common.export'))))
    const choice = await t.until(() => shown('[role="menuitem"]').find((b) => text(b).includes(label)), 3000)
    const n = exported.length
    t.press(choice)
    await t.until(() => exported.length > n, 15000)
    const last = exported[exported.length - 1]
    t.log(`${label}: ${Object.keys(last.request).join()} ${JSON.stringify(last.result)}`)
    t.check(`${label} is written`, !!last?.result?.path && (last.request.table?.rows.length ?? 3) === 3 && last.result.warnings.length === 0, JSON.stringify(last?.result))
  }
  const csvPath = exported[0]?.result?.path
  await t.call('automation_grant', { path: csvPath })
  const [csv] = await window.api.readTextFiles([csvPath])
  t.log('csv: ' + JSON.stringify(csv.content?.slice(0, 900)))
  const csvLine = (csv.content ?? '').split(/\r?\n/).find((l) => l.includes('Chen')) ?? ''
  t.check('the CSV keeps "not stated" and "does not apply" apart', csvLine.includes(tr('labiia.records.state.missing')) && csvLine.includes(tr('labiia.records.state.notApplicable')), csvLine)

  // From a row to its evidence.
  t.log('rows: ' + gridRows().map(text).join(' || ') + ' // columns: ' + column('Kind'))
  down(cell('Ana', 'Kind'))
  await t.sleep(300)
  const toEvidence = table.querySelector(`select[aria-label="${tr('labiia.records.table.goToEvidence')}"]`)
  t.check('a record with two passages offers both', !!toEvidence && toEvidence.options.length === 3, toEvidence && [...toEvidence.options].map((o) => o.textContent).join(' | '))
  set(toEvidence, '1')
  await t.until(() => !dialog() && docs.getState().viewedDocumentGuid === docByName('Interview - Ben.txt').guid, 5000)
  await t.sleep(500)
  t.check('going to the evidence closes the table and opens its document', !dialog() && docs.getState().viewedDocumentGuid === docByName('Interview - Ben.txt').guid)
  await shot('evidence-opened')

  // ── A table of records in a report ──────────────────────────────────
  t.press(shown('.ribbon-tab').find((e) => text(e) === tr('labiia.ribbon.tabAnalyses')))
  t.press(await t.until(() => shown('.ribbon-btn[data-ribbon-id="reports"]')[0], 3000))
  const adder = await t.until(() => shown(`select[aria-label="${tr('labiia.records.report.add')}"]`)[0], 8000)
  t.check('a report offers a table of each record type', !!adder && adder.options.length === 2)
  const printed = []
  const print = window.api.exportPdf
  window.api.exportPdf = async (html, ...rest) => { const path = await print(html, ...rest); printed.push({ html, path }); return path }
  set(adder, type().guid)
  await t.sleep(1500)
  t.press(shown('[role="checkbox"], input[type="checkbox"], [role="switch"], label').find((e) => text(e) === tr('labiia.records.report.evidence') || text(e.closest('label')) === tr('labiia.records.report.evidence')))
  await t.sleep(1500)
  await both('report-records')
  t.press(button(tr('common.exportPdf')))
  await t.until(() => printed.length, 30000)
  const html = printed[0]?.html ?? ''
  t.check('the report is written to PDF', !!printed[0]?.path, JSON.stringify(printed[0]?.path))
  t.log('pdf: ' + printed[0]?.path)
  t.check('with the passages under the table, when asked', html.includes('I skip meals at the end of the month') && html.includes('I work two jobs to cover the rent'))
  t.check('with "not stated" and "does not apply" apart', html.includes(tr('labiia.records.state.missing')) && html.includes(tr('labiia.records.state.notApplicable')))
  t.press(shown('.ribbon-tab').find((e) => text(e) === tr('toolbar.tabHome')))
  await openDocument('Interview - Ben.txt')

  // ── Records are not codes of the research ───────────────────────────
  const system = (all) => all.filter((c) => c === 'Barrier' || /^records$/i.test(c))
  const inPanel = shown('[role="tree"] [role="treeitem"][aria-level]').filter((e) => !e.closest('.labiia-records'))
  t.check('the Codes panel does not list the record type', !inPanel.some((e) => /^Barrier/.test(text(e))), inPanel.map(text).join(' | '))
  queries.getState().setComplexQuery({ documentFilter: {}, codeCondition: { type: 'any' } })
  await t.until(() => { const s = queries.getState(); return s.isActive && !s.isLoading }, 30000)
  await t.sleep(500)
  const matched = queries.getState().results.flatMap((r) => r.matchedCodes.map((c) => c.name ?? codes.getState().findCode(c.codeGuid ?? c)?.name))
  t.check('a query for any code does not find them', queries.getState().results.length > 0 && system(matched).length === 0, `${queries.getState().results.length} results, ${[...new Set(matched)].join()}`)
  queries.getState().clearQuery()
  const openBook = window.api.openCodebookWindow
  let book
  window.api.openCodebookWindow = (d) => { book = d; return openBook(d) }
  t.press(shown('.ribbon-btn[data-ribbon-id="codebook"]')[0])
  let n = 0
  const inBook = async () => {
    const k = 'e2e-book:' + n++
    localStorage.removeItem(k)
    try { await t.call('automation_eval', { label: 'codebook', script: `localStorage.setItem('${k}', document.body.innerText)` }) } catch { return null }
    return t.until(() => localStorage.getItem(k), 2000, 100)
  }
  const bookText = await t.until(async () => { const x = await inBook(); return x && x.includes('Wellbeing') ? x : null }, 20000, 500)
  t.check('the codebook lists the codes, not the record types', !!bookText && !bookText.includes('Barrier'), (bookText ?? '').slice(0, 300))
  await shot('codebook|codebook')
  await t.call('automation_eval', { label: 'codebook', script: 'window.close()' }).catch(() => {})

  // ── Merging two records ─────────────────────────────────────────────
  const tree2 = shown('.labiia-records [role="tree"]')[0]
  const recordItems = () => shown('[role="treeitem"][aria-level="2"]', tree2)
  const byName = (who) => recordItems().find((e) => text(e).includes(who))
  t.log('panel: ' + recordItems().map(text).join(' | ') + ' // ' + shown('.labiia-records').length)
  t.press(byName('Chen'))
  await t.sleep(300)
  t.log('after: ' + recordItems().map(text).join(' | ') + ' // bar ' + shown('.labiia-records-bar').length + ' list ' + Math.round(shown('.labiia-records .panel-content')[0]?.getBoundingClientRect().height))
  await both('records-panel-selected')
  byName('Dee').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
  await t.sleep(300)
  t.press(button(tr('labiia.records.merge.apply'), shown('.labiia-records')[0]))
  const merge = await t.until(dialog, 3000)
  t.check('merging says where the two disagree', !!merge && text(merge).includes(tr('labiia.records.merge.conflict', { name: 'Kind' })), text(merge))
  await both('records-merge')
  t.press(button(tr('labiia.records.merge.apply'), merge))
  await t.until(() => records().length === 2, 3000)
  const kept = records()[1]
  t.check('one record stays, with the evidence of both', records().length === 2 && kept.evidence.length === 3, `${records().length} records, ${kept?.evidence.length} passages`)
  await undoRedo(false)
  t.check('one Ctrl+Z gives the two back', records().length === 3)
  await undoRedo(true)
  t.check('Redo merges again', records().length === 2)

  key(document.body, 's', { code: 'KeyS', ctrlKey: true })
  t.check('the project is saved', !!(await t.until(() => !project.getState().isDirty, 30000)))
}
