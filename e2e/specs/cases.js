// Cases: importing a focus group offers its speakers, seven become cases in
// one step, a second document adds to one of them, and from then on filters,
// groupings and results speak of what each person says. Ends with a
// conversation of 2 thousand turns. cases.after.js reopens the project.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const tags = (await t.module('stores/tag-store')).useTagStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const queries = (await t.module('stores/query-store')).useQueryStore
  const tabs = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const tabIds = await t.module('utils/tab-ids')
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const subjects = await t.module('labiia/attributes/subjects')

  const dialog = () => document.querySelector('[aria-labelledby="labiia-speakers-title"]')
  const buttons = (root) => [...(root?.querySelectorAll('button') ?? [])].filter(t.visible)
  const button = (label, root = document) => buttons(root).find((b) => b.textContent.trim() === label)
  const panel = () => document.querySelector('.labiia-cases')
  const rows = () => [...(panel()?.querySelectorAll('[role="option"]') ?? [])]
  const names = () => rows().map((r) => r.querySelector('.labiia-case-name')?.textContent.trim())
  const row = (name) => rows().find((r) => r.querySelector('.labiia-case-name')?.textContent.trim() === name)
  const caseOf = (name) => Object.values(state.getState().data.cases).find((c) => codes.getState().findCode(c.codeGuid)?.name === name)
  const key = async (opts) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true, ...opts }))
    await t.sleep(900)
  }
  const importText = async (name) => {
    const path = project.getState().filePath.replace(/[^\\/]+$/, name)
    // Stands in for choosing the file in the dialog.
    await t.call('automation_grant', { path })
    const [file] = await window.api.readTextFiles([path])
    if (file.error) throw new Error(file.error)
    return docs.getState().addSource(file.name, file.content, undefined, file.formatting)
  }
  const caseSpeech = (sourceGuid, name) => {
    const guid = caseOf(name)?.codeGuid
    return docs.getState().sources.find((s) => s.guid === sourceGuid).selections.filter((s) => s.codings.some((c) => c.codeGuid === guid))
  }

  // The window remembers a panel closed in an earlier run; a new computer has it open.
  ;(await t.module('labiia/cases/cases-panel-store')).useCasesPanel.setState({ closed: false, opened: false })

  // ── The focus group ──
  const plainCodes = () => document.querySelector('.code-tree, .code-browser')?.textContent ?? ''
  t.check('no Cases panel in a project without cases', !panel())
  const group = await importText('Grupo focal.txt')
  t.check('the dialog opens by itself', !!(await t.until(dialog, 8000)))
  const speakers = [...dialog().querySelectorAll('tbody tr')]
  t.check('seven speakers', speakers.length === 7, String(speakers.length))
  const roles = speakers.map((r) => r.querySelector('th strong').textContent + ':' + r.querySelector('select').value)
  t.check('the moderator is guessed, the others take part', roles.join() === 'Moderadora:moderator,Ana:participant,Bruno:participant,Célia:participant,Davi:participant,Eva:participant,Fábio:participant', roles.join())
  const apply = () => buttons(dialog()).pop()
  t.check('the button says what it will do', /7 cases/.test(apply().textContent) && /22/.test(apply().textContent), apply().textContent)
  await t.sleep(1200)
  t.press(apply())
  t.check('the panel appears with the seven', !!(await t.until(() => rows().length === 7, 5000)), names().join())
  t.check('no case among the codes', !plainCodes().includes('Fábio'))
  const second = caseSpeech(group, 'Bruno')[0]
  const text = docs.getState().sourceContents[group]
  t.check('a speech goes on over its paragraphs, without the label', [...text].slice(second.startPosition, second.endPosition).join('').replace(/\s+/g, ' ') === 'A fila começa de madrugada, mesmo com chuva. E no inverno é pior, porque não há cobertura.')
  t.check('the notice says it', document.body.textContent.includes('22 speech turns marked'))

  await key({})
  t.check('one Undo takes the seven back', Object.keys(state.getState().data.cases).length === 0 && !panel(), String(Object.keys(state.getState().data.cases).length))
  await key({ shiftKey: true })
  t.check('and Redo brings them', !!(await t.until(() => rows().length === 7, 5000)))

  // ── The same person in another document ──
  const interview = await importText('Entrevista com Ana.txt')
  t.check('the interview offers its speakers too', !!(await t.until(dialog, 8000)))
  const ana = [...dialog().querySelectorAll('tbody tr')].find((r) => r.querySelector('th strong').textContent === 'ANA')
  t.check('ANA is suggested as the case Ana', ana?.querySelectorAll('select')[1].value === caseOf('Ana').codeGuid)
  t.press(apply())
  await t.until(() => rows().length === 8, 5000)
  t.check('one case more, not two', rows().length === 8, names().join())
  t.check('Ana is heard in two documents', caseSpeech(group, 'Ana').length === 3 && caseSpeech(interview, 'Ana').length === 2)

  // ── Merging, by the panel ──
  t.press(row('Entrevistadora'))
  await t.sleep(200)
  row('Moderadora').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
  await t.sleep(300)
  t.press(button('Merge', panel()))
  const merge = await t.until(() => [...document.querySelectorAll('[role="dialog"]')].filter(t.visible).pop(), 3000)
  t.check('merging asks which name stays', !!merge && merge.textContent.includes('Which name stays'))
  t.press(buttons(merge).pop())
  await t.until(() => rows().length === 7, 5000)
  t.check('two become one, and the other name is kept as an alias', rows().length === 7 && !!caseOf('Moderadora')?.aliases.includes('Entrevistadora'), names().join())

  // ── A characteristic, a code and the question the researcher asks ──
  const gender = tags.getState().createCategory('Gender', 'list')
  subjects.setManyValues(['Ana', 'Célia', 'Eva', 'Bruno', 'Davi', 'Fábio'].map((n, i) => ({ ref: { kind: 'case', codeGuid: caseOf(n).codeGuid }, categoryGuid: gender, values: [i < 3 ? 'F' : 'M'] })))
  const category = gender
  await t.sleep(500)
  t.check('the panel shows the characteristic', row('Ana').textContent.includes('F'), row('Ana').textContent)

  const code = codes.getState().addCode('Wait', '#aa3300')
  // One passage inside each speech of Ana and Bruno, and one of the moderator.
  for (const name of ['Ana', 'Bruno', 'Moderadora']) {
    for (const s of caseSpeech(group, name)) {
      const guid = docs.getState().addSelection(group, s.startPosition, s.startPosition + 12, 'x')
      docs.getState().addCodingToSelection(group, guid, code)
    }
  }
  const F = tags.getState().tags.find((x) => x.categoryGuid === category && (x.value ?? x.name) === 'F').guid
  const { emptyDocumentFilter } = await t.module('utils/document-graph')
  const { nodes, conns } = { nodes: [{ id: 'k', kind: 'case', x: 40, y: 40, caseMode: 'attribute', tagCategoryGuid: category, tagGuid: F }, { id: 'r', kind: 'result', x: 400, y: 40 }], conns: [{ id: 'c', from: 'k', to: 'r', toPort: 0 }] }
  const tabOf = async (toolType, config) => {
    const tabId = tabIds.makeAnalysisTabId(toolType, 'cases-' + toolType + Math.random())
    tabs.getState().add(tabId, { toolType, title: toolType, config, poppedOut: false })
    docs.getState().openToolTab(tabId)
    await t.sleep(2500)
    const headings = [...document.querySelectorAll('h2')].filter(t.visible)
    let root = headings[headings.length - 1]
    while (root && root.offsetHeight < 300) root = root.parentElement
    return root
  }
  const resultsOf = async (click) => {
    queries.getState().clearQuery()
    await t.sleep(50)
    click()
    return (await t.until(() => { const s = queries.getState(); return s.isActive && !s.isLoading }, 30000)) ? queries.getState().results.length : -1
  }

  const grid = await tabOf('codes-in-documents', { codeGuids: [code] })
  const byCases = button('Cases', grid) ?? buttons(grid).find((b) => b.getAttribute('aria-label') === 'Group by cases')
  t.check('Group by offers the cases', !!byCases)
  if (byCases) {
    t.press(byCases)
    const item = await t.until(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes('Gender')), 3000)
    t.check('and the characteristic of cases', !!item)
    t.press(item)
    await t.sleep(1500)
    const heads = [...grid.querySelectorAll('th')].map((h) => h.textContent.trim())
    t.check('a column for each value', heads.some((h) => /^F\b/.test(h)) && heads.some((h) => /^M\b/.test(h)), heads.join(' | '))
    const cells = [...grid.querySelectorAll('td')].filter((c) => /^[1-9]\d*$/.test(c.textContent.trim()))
    t.check('three passages of women, three of men, and the moderator in neither', cells.map((c) => c.textContent.trim()).slice(0, 4).join() === '3,3,6,6', cells.map((c) => c.textContent.trim()).join())
    for (const cell of cells) {
      const target = cell.querySelector('[role="button"], button, [data-clickable]') ?? cell
      const n = Number(cell.textContent)
      const found = await resultsOf(() => t.press(target))
      t.check(`clicking ${n} shows ${n}`, found === n, String(found))
    }
  }

  // ── The table opened as a Framework Matrix keeps the people apart ──
  const openMatrix = async (from) => {
    t.press(button('Open as Framework Matrix', from))
    return t.until(() => {
      const h = [...document.querySelectorAll('h2')].filter(t.visible).pop()
      if (!h || !/Framework Matrix/.test(h.textContent)) return null
      let root = h
      while (root && root.offsetHeight < 300) root = root.parentElement
      return root?.querySelector('textarea') ? root : null
    }, 8000)
  }
  const matrixRows = (root) => [...root.querySelectorAll('tbody tr')].filter((r) => t.visible(r) && r.querySelector('textarea') && !/Respondent/.test(r.firstElementChild.textContent)).map((tr) => ({
    tr,
    // The name, without the arrow of a group or its number of members.
    name: ['Moderadora', 'Ana', 'Bruno', 'Célia', 'Davi', 'Eva', 'Fábio', 'Gender'].find((n) => tr.firstElementChild.textContent.includes(n)) ?? tr.firstElementChild.textContent.trim().replace(/[^A-Za-z]/g, ''),
    count: Number([...tr.querySelectorAll('td *')].find((e) => e.children.length === 0 && /^\d+$/.test(e.textContent.trim()) && !tr.firstElementChild.contains(e))?.textContent ?? 0)
  }))
  const byGender = await openMatrix(grid)
  t.check('the table opens as a matrix', !!byGender)
  const women = matrixRows(byGender)
  t.check('a row for each value, with its people and what they say', women.map((r) => `${r.name}:${r.count}`).join().startsWith('Gender:6,F:3,Ana:3,Célia:0,Eva:0,M:3,Bruno:3'), women.map((r) => `${r.name}:${r.count}`).join())

  const everyone = await tabOf('codes-in-documents', { codeGuids: [code], groupBy: [{ kind: 'cases' }] })
  const matrix = await openMatrix(everyone)
  // Documents nobody was recognised in are rows of their own, after the people.
  const people = matrixRows(matrix).filter((r) => !r.tr.firstElementChild.textContent.includes('Interview - '))
  const line = people.map((r) => `${r.name}:${r.count}`).join()
  t.check('a row for each case, also with nothing coded', people.length === 7 && ['Ana:3', 'Bruno:3', 'Moderadora:4', 'Célia:0', 'Fábio:0'].every((x) => line.includes(x)), line)
  const said = (name) => new Set(caseSpeech(group, name).map((s) => s.startPosition))
  for (const name of ['Ana', 'Bruno', 'Célia']) {
    const r = people.find((x) => x.name === name)
    const found = await resultsOf(() => r.tr.querySelector('textarea').focus())
    const starts = queries.getState().results.map((x) => x.startPosition)
    t.check(`the cell of ${name} brings only what ${name} says`, Math.max(found, 0) === r.count && starts.every((x) => said(name).has(x)), `${found}`)
    document.activeElement?.blur()
  }
  const box = people.find((r) => r.name === 'Ana').tr.querySelector('textarea')
  box.focus()
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'Ana espera.')
  box.dispatchEvent(new Event('input', { bubbles: true }))
  box.blur()
  await t.sleep(1500)
  const matrixTab = Object.values(tabs.getState().instances).filter((x) => x.toolType === 'framework-matrix').pop()
  t.check('the summary is kept under the case', matrixTab?.config.summaries[`case:${caseOf('Ana').codeGuid}|${code}`] === 'Ana espera.', JSON.stringify(matrixTab?.config.summaries))
  window.api.sendAnalysisAction('save-analysis', { guid: 'e2e-matrix', toolType: 'framework-matrix', name: 'People', config: matrixTab.config })

  // The same by the box of the Document Selector.
  const filtered = { ...emptyDocumentFilter(), graph: { nodes, conns } }
  const only = await tabOf('codes-in-documents', { codeGuids: [code], docFilter: filtered })
  const count = [...only.querySelectorAll('td')].map((c) => c.textContent.trim()).filter((x) => /^[1-9]\d*$/.test(x))
  t.check('only what women say is counted', count.length > 0 && count.every((x) => x === '3'), count.join())

  // A table that leaves the men and the moderator out opens as a matrix that does too.
  const partial = await openMatrix(only)
  const partialCounts = matrixRows(partial).map((r) => r.count)
  t.check('the matrix goes on reading only what women say, and says so', partialCounts.reduce((a, b) => a + b, 0) === 3 && !!partial.querySelector('[role="note"]') && partial.textContent.includes('reads only part'), partialCounts.join())
  const whole = button('Read whole documents', partial)
  t.press(whole)
  await t.sleep(800)
  t.check('unless asked to read everything', matrixRows(partial).reduce((a, r) => a + r.count, 0) === 10, matrixRows(partial).map((r) => r.count).join())

  // ── The reader ──
  docs.getState().viewDocument(group)
  await t.sleep(1500)
  const chips = () => [...document.querySelectorAll('[data-speaker-chip]')].filter(t.visible)
  t.check('the names stand beside the text', chips().length >= 7, String(chips().length))
  const toggle = document.querySelector('[data-speaker-toggle]')
  t.check('there is a button to hide them', !!toggle)
  if (toggle) {
    const press = toggle.matches('button, input') ? toggle : toggle.querySelector('button, input') ?? toggle
    t.press(press)
    await t.sleep(500)
    t.check('it hides them', chips().length === 0, String(chips().length))
    t.press(press)
    await t.sleep(500)
    t.check('and shows them again', chips().length >= 7, String(chips().length))
  }

  // ── Two thousand turns ──
  let worst = 0
  let last = performance.now()
  let watching = true
  const watch = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; if (watching) requestAnimationFrame(watch) }
  const timed = async (label, limit, fn) => {
    last = performance.now(); worst = 0; watching = true
    requestAnimationFrame(watch)
    const start = performance.now()
    const ok = await fn()
    const ms = Math.round(performance.now() - start)
    watching = false
    t.check(`${label}: ${ms} ms, longest pause ${Math.round(worst)} ms`, ok && worst < limit)
  }
  let long
  await timed('importing 2 thousand turns and offering the speakers', 2000, async () => { long = await importText('Conversa longa.txt'); return t.until(dialog, 15000, 50) })
  await timed('marking them', 3000, async () => { t.press(apply()); return t.until(() => docs.getState().sources.find((s) => s.guid === long).selections.length === 2000, 20000, 20) })
  await t.sleep(1500)
  await timed('opening the document', 3000, async () => {
    docs.getState().viewDocument(long)
      return t.until(() => document.querySelector('.text-document')?.textContent.includes('Fala de número 1.') && chips().length > 5, 20000, 50)
  })
  const scroller = () => { let el = document.querySelector('.text-document'); while (el && !(el.scrollHeight > el.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement; return el }
  await timed('scrolling through it', 700, async () => {
    const el = scroller()
    if (!el) return false
    for (let i = 1; i <= 40; i++) { el.scrollTop = (el.scrollHeight - el.clientHeight) * i / 40; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))) }
    return document.body.textContent.includes('Fala de número 2000.')
  })
  await timed('one Undo of the 2 thousand', 3000, async () => { await key({}); return docs.getState().sources.find((s) => s.guid === long).selections.length === 0 })
  await key({ shiftKey: true })
  t.check('and Redo', docs.getState().sources.find((s) => s.guid === long).selections.length === 2000)

  // ── A whole document ──
  const edit = await t.module('labiia/cases/edit')
  edit.setWholeDocuments([interview], caseOf('Ana').codeGuid)
  await t.sleep(500)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }))
  t.check('the project is saved', !!(await t.until(() => !project.getState().isDirty, 30000)))
}
