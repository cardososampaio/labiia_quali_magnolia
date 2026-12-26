// Code patterns: which combinations of the chosen codes there are, and in
// whom. Four documents of two people are compared, first each document and
// then each person, who has in two documents what neither document has. The
// ways of counting, the way to the passages and the saved analysis are used
// as a researcher would.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const tabs = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const queries = (await t.module('stores/query-store')).useQueryStore
  const tabIds = await t.module('utils/tab-ids')
  const { createCase } = await t.module('labiia/cases/edit')
  const { emptyDocumentFilter } = await t.module('utils/document-graph')

  const TEXT = 'A clínica fecha cedo. Falta remédio. O ônibus demora.'
  const [hours, medicine, bus] = ['Horário', 'Remédio', 'Transporte'].map((name) => codes.getState().addCode(name))
  const nina = createCase('Nina', { role: 'participant' })
  const otto = createCase('Otto', { role: 'participant' })
  const mark = (guid, start, end, code) => {
    const sel = docs.getState().addSelection(guid, start, end, TEXT.slice(start, end))
    docs.getState().addCodingToSelection(guid, sel, code)
  }
  const add = (name, person, ...parts) => {
    const guid = docs.getState().addSource(name, TEXT)
    mark(guid, 0, TEXT.length, person)
    for (const p of parts) mark(guid, ...p)
    return guid
  }
  const part = (words, code) => [TEXT.indexOf(words), TEXT.indexOf(words) + words.length, code]
  const H = part('A clínica fecha cedo.', hours), M = part('Falta remédio.', medicine), B = part('O ônibus demora.', bus)
  const n1 = add('Nina 1', nina, H, part('clínica', hours), part('fecha cedo', hours))
  const n2 = add('Nina 2', nina, M)
  const o1 = add('Otto 1', otto, H, M, B)
  const o2 = add('Otto 2', otto)
  await t.sleep(800)

  t.press([...document.querySelectorAll('.ribbon-tab')].find((b) => b.textContent.trim() === 'Analyses'))
  t.check('the ribbon offers it', !!(await t.until(() => [...document.querySelectorAll('.ribbon-btn')].find((b) => /^code patterns$/i.test(b.querySelector('.ribbon-label')?.textContent.trim() ?? '')), 3000)))

  const tabId = tabIds.makeAnalysisTabId('code-patterns', 'e2e')
  tabs.getState().add(tabId, { toolType: 'code-patterns', title: 'Code patterns', poppedOut: false, config: { docFilter: { ...emptyDocumentFilter(), sourceGuids: [n1, n2, o1, o2] } } })
  docs.getState().openToolTab(tabId)
  const panel = () => [...document.querySelectorAll('.labiia-patterns')].find(t.visible)
  t.check('it asks for the codes first', !!(await t.until(() => panel()?.textContent.includes('Choose the codes you want to see combined.'), 10000)))

  const button = (label, root = panel()) => [...(root?.querySelectorAll('button') ?? [])].filter(t.visible).find((b) => b.textContent.trim() === label)
  const set = async (label, value) => {
    const select = [...panel().querySelectorAll('label')].find((l) => l.textContent.startsWith(label)).querySelector('select')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await t.sleep(400)
  }
  const tick = async (label) => { [...panel().querySelectorAll('label')].find((l) => l.textContent.trim() === label).querySelector('input').click(); await t.sleep(400) }
  const grid = (i = 0) => [...(panel()?.querySelectorAll('[role="grid"]') ?? [])][i]
  const cells = (i = 0) => [...(grid(i)?.querySelectorAll('[role="row"]') ?? [])].map((r) => [...r.querySelectorAll('[role="gridcell"]')]).filter((r) => r.length)
  const table = () => Object.fromEntries(cells().map((r) => [r[0].textContent.trim(), r.slice(1, 4).map((c) => c.textContent.trim()).join('|')]))
  const seen = (expected) => t.until(() => JSON.stringify(Object.entries(table()).sort()) === JSON.stringify(Object.entries(expected).sort()), 5000)

  // ── Choosing the codes, as anyone does ──
  t.press(button('Select codes'))
  const picker = await t.until(() => document.querySelector('.ip-dialog'), 5000)
  for (const name of ['Horário', 'Remédio', 'Transporte']) {
    ;[...picker.querySelectorAll('.ip-row')].find((r) => r.querySelector('.ip-label').textContent.trim() === name).querySelector('input').click()
    await t.sleep(150)
  }
  ;[...picker.querySelectorAll('.modal-actions button, button:not(.secondary):not([role="tab"])')].filter(t.visible).pop().click()
  t.check('documents, each with exactly its codes; a code used three times counts once', await seen({
    'Horário': '1|25|Nina 1', 'Remédio': '1|25|Nina 2', 'Horário + Remédio + Transporte': '1|25|Otto 1', 'None of those chosen': '1|25|Otto 2'
  }), JSON.stringify(table()))
  t.check('the heading says what is counted', panel().textContent.includes('Documents with exactly these codes'))

  await set('Count', 'contains')
  t.check('containing them, whoever has more is in more rows', await seen({
    'Horário': '2|50|Nina 1; Otto 1', 'Remédio': '2|50|Nina 2; Otto 1', 'Horário + Remédio + Transporte': '1|25|Otto 1', 'None of those chosen': '1|25|Otto 2'
  }), JSON.stringify(table()))
  t.check('and it says so', panel().textContent.includes('Documents containing these codes') && panel().textContent.includes('add up to more than 100%'))
  await set('Count', 'exact')

  await tick('Show those with none of the chosen codes')
  t.check('without "none", the percentages are of the others, and it says how many are missing', (await seen({
    'Horário': '1|33.3|Nina 1', 'Remédio': '1|33.3|Nina 2', 'Horário + Remédio + Transporte': '1|33.3|Otto 1'
  })) && /1 with none of the chosen codes/.test(panel().textContent), JSON.stringify(table()))
  await tick('Show those with none of the chosen codes')

  // ── People ──
  await set('Compare', 'case')
  t.check('a person has what two documents have', await seen({ 'Horário + Remédio': '1|50|Nina', 'Horário + Remédio + Transporte': '1|50|Otto' }), JSON.stringify(table()))

  const open = (el) => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 })); el.click() }
  open(cells().find((r) => r[0].textContent.trim() === 'Horário + Remédio')[0])
  const who = await t.until(() => cells(1).length > 0 && cells(1).map((r) => r.map((c) => c.textContent.trim()).join('|')), 5000)
  t.check('clicking the combination shows who has it, and how many passages', String(who) === 'Nina|4', String(who))
  queries.getState().clearQuery()
  open(cells(1)[0][0])
  await t.until(() => queries.getState().isActive && !queries.getState().isLoading && queries.getState().results.length > 0, 10000)
  const found = queries.getState().results
  t.check('clicking the person lists each passage, of the two documents and no one else', found.length === 4 && found.every((r) => [n1, n2].includes(r.sourceGuid)), JSON.stringify(found.map((r) => [r.sourceGuid === n1, r.startPosition, r.endPosition])))

  // ── Saving ──
  docs.getState().openToolTab(tabId)
  await t.until(panel, 5000)
  button('Save Analysis').click()
  const name = await t.until(() => panel().querySelector('.modal input'), 3000)
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(name, 'Barreiras')
  name.dispatchEvent(new Event('input', { bubbles: true }))
  await t.sleep(200)
  button('Save').click()
  const saved = await t.until(() => project.getState().savedAnalyses?.find((a) => a.name === 'Barreiras'), 5000)
  t.check('every choice is saved', saved?.toolType === 'code-patterns' && saved.config.unit === 'case' && saved.config.mode === 'exact' && saved.config.showNone === true && saved.config.includeUncoded === true && saved.config.includeSubcodes === true && saved.config.selectedCodes.length === 3, JSON.stringify(saved?.config))
  const { renderAnalysisItemHtml } = await t.module('components/Analysis/report-analysis')
  const html = renderAnalysisItemHtml({ id: 'I', kind: 'analysis', toolType: 'code-patterns', refGuid: saved.guid, options: {} }, 'a')
  t.check('a report says the codes, the rule and who they are', ['Codes: Horário, Remédio, Transporte.', 'Cases with exactly these codes', 'Horário + Remédio', 'Nina'].every((x) => html.includes(x)), html.replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400))
  t.check('the project is saved', !!(await t.until(() => !project.getState().isDirty, 30000)))
}
