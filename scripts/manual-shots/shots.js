// Walks the program's main window through the screens the manual shows,
// injected by the debug-only MAGNOLIA_AUTOMATION hook. Before each picture
// it logs "SHOT <name>" and waits; run.mjs takes the picture meanwhile.
;(async () => {
  if (window.top !== window || window.__manualShots) return
  window.__manualShots = true
  // The guided tour's invitation, made on a computer's first run, would cover the corner of the window.
  localStorage.setItem('labiia.tour', '{"invited":true}')
  await new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r)))
  // The words of the screen and of the project, in the manual's language;
  // run.mjs writes them before this script.
  const W = window.__manualWords
  const call = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args)
  const log = (m) => call('automation_log', { message: String(m) })
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const visible = (el) => !!el && el.offsetParent !== null
  async function waitFor(fn, what, timeout = 20000) {
    const end = Date.now() + timeout
    for (;;) {
      const v = fn()
      if (v) return v
      if (Date.now() > end) throw new Error('timed out waiting for ' + what)
      await sleep(250)
    }
  }
  function press(el, double = false) {
    for (const t of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true }))
    el.click()
    if (double) el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }))
  }
  // The walk clicks without a mouse, so the web view marks where the keyboard is: a reader would not see that ring.
  document.head.append(Object.assign(document.createElement('style'), { textContent: ':focus-visible:not(input, textarea, select) { outline: none !important; box-shadow: none !important; } .labiia-grid::after { display: none !important; }' }))
  async function shot(name) {
    await sleep(1200)
    await log('SHOT ' + name)
    await sleep(3000)
  }
  const leaf = (text) => [...document.querySelectorAll('*')].find((x) => x.children.length === 0 && x.textContent.trim() === text && visible(x) && !x.closest('[data-margin-label]'))
  const button = (text, root = document) => [...root.querySelectorAll('button')].filter((b) => visible(b) && b.textContent.trim().includes(text)).pop()
  // The manual is public: folder paths show a generic user name, not the name
  // of whoever took the pictures.
  function hidePaths(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    // A build kept elsewhere: show where an installed one is.
    const built = W.appFolder?.split('\\AppData\\Local\\').pop()
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      n.nodeValue = n.nodeValue
        .replace(/\\Packages\\Claude_[^\\]+\\LocalCache\\Local/g, '')
        .replace(built ? '\\Local\\' + built : '\0', '\\Local\\labiia_quali')
        // A development build runs from the sources: show where an installed one is.
        .replace(/([A-Z]:\\Users\\[^\\]+)\\.+\\src-tauri\\\.\.\\/g, '$1\\AppData\\Local\\labiia_quali\\')
        .replace(/([A-Z]:\\Users\\)[^\\]+/g, '$1' + W.folder)
        .replace(/\\Temp\\labiia-manual-[^\\]+/g, '\\Temp\\labiia')
        // The manual of a version is made before its number changes in the program.
        .replace(/^labiia_quali \d+\.\d+\.\d+/, (now) => (W.version ? `labiia_quali ${W.version}` : now))
    }
  }
  async function ribbonTab(name) {
    press(await waitFor(() => [...document.querySelectorAll('.ribbon-tab')].find((t) => t.textContent.trim() === name), 'the ribbon tab ' + name))
    await sleep(500)
  }
  async function step(name, fn) {
    if (W.only ? !W.only.includes(name) : W.alone.includes(name)) return
    try { await fn() } catch (e) { await log('ISSUE ' + name + ': ' + (e && e.message ? e.message : e)) }
  }

  async function lexical(id, name, timeout) {
    await ribbonTab(W.lexical)
    const before = new Set(document.querySelectorAll('.lex-tab'))
    press(await waitFor(() => { const b = document.querySelector(`.ribbon-btn[data-ribbon-id="${id}"]`); return visible(b) && b }, id))
    const tab = await waitFor(() => [...document.querySelectorAll('.lex-tab')].find((t) => !before.has(t) && visible(t)), `the tab of ${id}`)
    const run = () => [...tab.querySelectorAll('.lex-run')].find(visible)
    await waitFor(() => { const b = run(); return b && !b.disabled }, `Run of ${id}`, 3 * 60 * 1000)
    for (let i = 0; i < 5; i++) {
      press(run())
      if (await waitFor(() => run()?.disabled || tab.querySelector('.lex-result-head'), id, 8000).catch(() => false)) break
    }
    await waitFor(() => tab.querySelector('.lex-run-error') || (tab.querySelector('.lex-result-head') && !run()?.disabled), `the result of ${id}`, timeout)
    await shot(name)
  }

  await call('automation_set_size', { width: 1400, height: 900 })
  await sleep(6000)

  await step('document', async () => {
    press(await waitFor(() => leaf(W.firstInterview), 'the first interview'), true)
    await sleep(1500)
    await shot('documento-codificado')
  })
  await step('coding bar', async () => {
    press(await waitFor(() => leaf(W.firstInterview), 'the first interview'), true)
    await sleep(1500)
    // The first question, which no code marks: the selection stands out.
    const view = await waitFor(() => document.querySelector('.text-document'), 'the document')
    const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    while (node && !node.nodeValue.trim().endsWith('?')) node = walker.nextNode()
    getSelection().setBaseAndExtent(node, 0, node, node.nodeValue.trimEnd().length)
    node.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    await waitFor(() => document.querySelector('.qc-bar'), 'the coding bar')
    await shot('barra-de-codificacao')
    press(document.querySelector('.qc-bar .qc-close'))
    getSelection().removeAllRanges()
    await sleep(500)
  })
  await step('code passages', async () => {
    press(await waitFor(() => leaf(W.firstCode), 'the first code'), true)
    await sleep(1500)
    await shot('trechos-de-um-codigo')
    // The query panel would cover the next screens.
    const head = leaf(W.query)
    const close = head && [...head.parentElement.querySelectorAll('button')].pop()
    if (close) press(close)
    await sleep(500)
  })
  await step('code frequencies', async () => {
    await ribbonTab(W.analyses)
    press(await waitFor(() => button(W.codeFrequencies), 'Code Frequencies'))
    await sleep(1500)
    // Grouped by the characteristic of the year, then every code in the rows.
    for (const which of ['group', 'codes']) {
      const all = [...document.querySelectorAll('button')].filter((b) => visible(b) && b.textContent.includes(W.selectManually))
      press(which === 'group' ? all[0] : all[all.length - 1])
      press(await waitFor(() => button(W.selectAll), 'Select All'))
      await sleep(300)
      press(await waitFor(() => [...document.querySelectorAll('button')].filter((b) => visible(b) && b.textContent.trim() === W.ok).pop(), 'OK'))
      await sleep(800)
    }
    await shot('frequencias-de-codigos')
  })
  await step('coding clusters', async () => {
    await ribbonTab(W.analyses)
    press(await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="coding-clusters"]'); return visible(b) && b }, 'Coding clusters'))
    const tab = await waitFor(() => [...document.querySelectorAll('.labiia-clustering-shell')].find(visible), 'the clusters tab')
    press(await waitFor(() => button(W.chooseCodes, tab), 'Select codes'))
    press(await waitFor(() => button(W.selectAll), 'Select All'))
    await sleep(300)
    press(await waitFor(() => [...document.querySelectorAll('button')].filter((b) => visible(b) && b.textContent.trim() === W.ok).pop(), 'OK'))
    const tree = await waitFor(() => tab.querySelector('.labiia-cluster-tree'), 'the dendrogram')
    tree.closest('.analysis-section').scrollIntoView({ block: 'end' })
    await shot('agrupamento-por-codificacao')
  })
  // The modules the page itself loaded, which hold the open project.
  const appModule = (file) => {
    const plain = location.origin + '/' + file
    const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.split('?')[0] === plain).pop()
    return import(loaded ?? plain)
  }
  await step('results table', async () => {
    const queries = (await appModule('stores/query-store.ts')).useQueryStore
    // How results were last looked at is remembered from one language to the next.
    localStorage.removeItem('labiia.queryTable')
    dispatchEvent(new StorageEvent('storage', { key: 'labiia.queryTable', newValue: null }))
    press(await waitFor(() => leaf(W.firstInterview), 'the first interview'), true)
    await sleep(1500)
    queries.getState().setComplexQuery({ documentFilter: {}, codeCondition: { type: 'any' } })
    const table = await waitFor(() => button(W.table), 'the Table button')
    press(table)
    await waitFor(() => document.querySelector('.labiia-grid-body-row'), 'the rows')
    press(await waitFor(() => [...document.querySelectorAll('.labiia-results-export button')].find(visible), 'Export'))
    await shot('resultados-em-tabela')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    queries.getState().setComplexQuery({ documentFilter: {}, codeCondition: { type: 'text', searchText: W.search, wholeWord: true } })
    // The last query's table stays up until the new results are in.
    await sleep(2000)
    press(await waitFor(() => button(W.concordance), 'Concordance'))
    const order = await waitFor(() => [...document.querySelectorAll('.labiia-grid-toolbar select')].find(visible), 'the order')
    order.value = 'right:1'
    order.dispatchEvent(new Event('change', { bubbles: true }))
    await waitFor(() => button(W.concordance)?.getAttribute('aria-pressed') === 'true', 'the concordance')
    await shot('concordancia')
    queries.getState().clearQuery?.()
    await sleep(500)
  })
  await step('spreadsheet', async () => {
    await call('automation_grant', { path: W.sheetPath })
    const [file] = await window.api.readTextFiles([W.sheetPath])
    if (file.error) throw new Error(file.error)
    const { queueTabularImport } = await appModule('labiia/tabular-import/TabularImportQueue.tsx')
    queueTabularImport(file)
    const next = () => { const b = button(W.next); return b && !b.disabled && b }
    press(await waitFor(next, 'the file step'))
    await sleep(500)
    press(await waitFor(next, 'the rows step'))
    await sleep(800)
    await shot('importar-planilha-colunas')
    press(await waitFor(next, 'the columns step'))
    const choice = await waitFor(() => document.querySelector('input[name="lexical"]'), 'the question about the lexical analyses')
    press(choice)
    press(await waitFor(() => { const b = button(W.importSheet); return b && !b.disabled && b }, 'Import'))
    await waitFor(() => !document.querySelector('.modal-overlay'), 'the import')
    await sleep(1000)
    // The ribbon opens on the tab it was left on; the grid is on the first.
    press(document.querySelector('.ribbon-tab'))
    const press2 = await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="attribute-grid"]'); return visible(b) && b }, 'the attribute grid').catch(() => null)
    if (!press2) await log('ISSUE spreadsheet: no attribute grid button on this tab')
    else {
      press(press2)
      const dialog = await waitFor(() => [...document.querySelectorAll('.modal')].find((m) => m.querySelector('[role="grid"]')), 'the grid')
      press(await waitFor(() => button(W.respondents, dialog), 'Respondents'))
      await sleep(800) // the documents' rows leave the screen
      // With rows selected, the fields that fill them are on screen.
      const rowNumbers = await waitFor(() => { const all = [...dialog.querySelectorAll('[role="rowheader"]')]; return all.length > 2 && all }, 'the rows')
      for (const [i, shiftKey] of [[1, false], [4, true]]) {
        rowNumbers[i].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, shiftKey }))
        await sleep(300)
      }
      await shot('grade-de-atributos')
      press([...dialog.querySelectorAll('.modal-actions button, button')].filter(visible).pop())
    }
    await sleep(500)
    await ribbonTab(W.lexical)
    press(await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="chd"]'); return visible(b) && b }, 'Reinert'))
    await waitFor(() => [...document.querySelectorAll('.lex-tab')].find(visible), 'the tab')
    await shot('unidade-de-texto')
  })
  await step('diagnostics', async () => {
    press(await waitFor(() => document.querySelector('.start-button'), 'the Start button'))
    await sleep(500)
    press(await waitFor(() => [...document.querySelectorAll('.start-menu-action')].find((b) => b.textContent.includes(W.diagnostics)), 'Program diagnostics'))
    await waitFor(() => document.querySelector('.labiia-diag-list'), 'the diagnostics list', 6 * 60 * 1000)
    hidePaths(document.querySelector('.labiia-diag'))
    await shot('diagnostico')
    press(button(W.close, document.querySelector('.labiia-diag')))
    await sleep(500)
  })
  await step('ai connections', async () => {
    await ribbonTab(W.ai)
    press(await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="ai-connections"]'); return visible(b) && b }, 'AI connections'))
    const dialog = await waitFor(() => { const d = document.querySelector('.labiia-ai-connections'); return visible(d) && d }, 'the AI connections window')
    await shot('conexoes-de-ia')
    press(button(W.close, dialog))
    await sleep(500)
  })
  await step('ai assistance', async () => {
    // What a reader sees the first time: every app installed, none connected.
    // Asked for real, it would show the connections of whoever took the
    // pictures, and a development build offers no Connect button.
    // Tauri's own `invoke` cannot be replaced, but its answers come by fetch.
    const real = window.fetch
    window.fetch = async (url, ...rest) => {
      const answer = await real(url, ...rest)
      if (!String(url).includes('mcp_status')) return answer
      const state = { ...(await answer.json()), claude: 'missing', claudeCode: 'missing', codex: 'missing', antigravity: 'missing', devBuild: false }
      return new Response(JSON.stringify(state), { status: answer.status, headers: answer.headers })
    }
    try {
      await ribbonTab(W.ai)
      press(await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="ai-review"]'); return visible(b) && b }, 'AI Assistance'))
      await waitFor(() => document.querySelector('[data-ai-app="codex"] button'), 'the Connect button')
      await shot('assistencia-de-ia')
    } finally {
      window.fetch = real
    }
  })
  await step('wordcloud', () => lexical('wordcloud', 'nuvem-de-palavras', 5 * 60 * 1000))
  await step('chd', () => lexical('chd', 'chd', 10 * 60 * 1000))
  await step('network', () => lexical('network-text', 'rede-textual', 5 * 60 * 1000))
  // Cases come last: they add a document, five cases and an attribute, which
  // would otherwise show in the other pictures.
  const G = W.group
  let cases = null
  await step('cases speakers', async () => {
    if (!G) throw new Error('the focus group is missing: run.mjs has to pass names.group to this script as "group"')
    const docs = (await appModule('stores/document-store.ts')).useDocumentStore
    const guid = docs.getState().addSource(G.name, G.text)
    docs.getState().viewDocument(guid)
    const dialog = await waitFor(() => document.querySelector('[aria-labelledby="labiia-speakers-title"]'), 'the speakers dialog')
    await shot('casos-falantes')
    press([...dialog.querySelectorAll('button')].filter(visible).pop())
    await waitFor(() => document.querySelectorAll('.labiia-cases [role="option"]').length === 5, 'the five cases')
    cases = { docs, guid }
  })
  await step('cases panel', async () => {
    if (!cases) throw new Error('needs the cases of "cases speakers"')
    const { docs, guid } = cases
    const codes = (await appModule('stores/code-store.ts')).useCodeStore
    const tags = (await appModule('stores/tag-store.ts')).useTagStore
    const state = (await appModule('labiia/state/store.ts')).useLabiiaState
    const subjects = await appModule('labiia/attributes/subjects.ts')
    const caseGuid = (name) => Object.keys(state.getState().data.cases).find((g) => codes.getState().findCode(g)?.name === name)
    const attribute = tags.getState().createCategory(G.attribute, 'list')
    subjects.setManyValues(Object.entries(G.values).map(([name, value]) => ({ ref: { kind: 'case', codeGuid: caseGuid(name) }, categoryGuid: attribute, values: [value] })))
    const codeGuid = (name, list = codes.getState().codes) => list.reduce((found, c) => found ?? (c.name === name ? c.guid : codeGuid(name, c.children ?? [])), undefined)
    for (const [code, phrase] of G.codings) {
      const start = G.text.indexOf(phrase)
      const selection = docs.getState().addSelection(guid, start, start + phrase.length, phrase)
      docs.getState().addCodingToSelection(guid, selection, codeGuid(code))
    }
    cases.codeGuids = [...new Set(G.codings.map(([code]) => codeGuid(code)))]
    docs.getState().viewDocument(guid)
    await waitFor(() => [...document.querySelectorAll('[data-speaker-chip]')].some(visible), 'the names beside the text')
    // The notice of how many turns were marked would cover part of the picture.
    await sleep(8000)
    await shot('casos-painel')
  })
  await step('cases group', async () => {
    if (!cases?.codeGuids) throw new Error('needs the codings of "cases panel"')
    const { t } = await appModule('i18n/index.ts')
    const tabs = (await appModule('stores/analysis-tabs-store.ts')).useAnalysisTabsStore
    const { makeAnalysisTabId } = await appModule('utils/tab-ids.ts')
    const tabId = makeAnalysisTabId('codes-in-documents', 'manual-cases')
    tabs.getState().add(tabId, { toolType: 'codes-in-documents', title: t('tools.codesInDocuments.label'), config: { codeGuids: cases.codeGuids }, poppedOut: false })
    cases.docs.getState().openToolTab(tabId)
    press(await waitFor(() => [...document.querySelectorAll(`button[aria-label="${t('labiia.cases.groupBy.button')}"]`)].find(visible), 'the Cases button of Grouped by'))
    press(await waitFor(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => visible(b) && b.textContent.includes(G.attribute)), 'the characteristic of the cases'))
    await sleep(1500)
    await shot('casos-agrupar')
  })
  // The code tools and the records, after the cases: they add relations and
  // records, which would otherwise show in the other pictures.
  const T = W.tools
  // The project's codes by their place in the made-up project, which is the
  // same in every language.
  async function projectCodes() {
    const codes = (await appModule('stores/code-store.ts')).useCodeStore.getState().codes
    return { money: codes[2], career: codes[3], reading: codes[0].children[0], routine: codes[0].children[2] }
  }
  // A value typed into a field, as the program hears it.
  function type(input, text) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await step('split code', async () => {
    const tool = await appModule('labiia/code-tools/store.ts')
    tool.openCodeTool('split', (await projectCodes()).money.guid)
    const dialog = await waitFor(() => document.querySelector('[aria-labelledby="labiia-split-title"]'), 'the split dialog')
    const columns = await waitFor(() => { const all = [...dialog.querySelectorAll('.labiia-split-column input[type="text"]')]; return all.length === 2 && all }, 'the two subcodes')
    for (let i = 0; i < 2; i++) { type(columns[i], T.split.names[i]); await sleep(300) }
    const rows = await waitFor(() => { const all = [...dialog.querySelectorAll('.labiia-tool-row')]; return all.length >= 4 && all }, 'the passages')
    // The last passage is left for the subcode of the rest.
    for (let i = 0; i < rows.length - 1; i++) {
      press([...dialog.querySelectorAll('.labiia-tool-row')][i].querySelectorAll('input[type="checkbox"]')[i < 2 ? 0 : 1])
      await sleep(300)
    }
    type(dialog.querySelector('.labiia-split-why'), T.split.why)
    await shot('dividir-codigo')
    // Without applying: the other pictures keep the code whole.
    tool.closeCodeTool()
  })
  await step('code relations', async () => {
    const tool = await appModule('labiia/code-tools/store.ts')
    const links = await appModule('labiia/links/edit.ts')
    const tags = (await appModule('stores/tag-store.ts')).useTagStore
    const { money, career, reading, routine } = await projectCodes()
    const code = (c) => ({ kind: 'code', guid: c.guid })
    const ready = (key) => links.READY_LINK_TYPES.find((x) => x.key === key).guid
    links.createLink({ typeGuid: ready('causes'), from: code(money), to: code(reading), comment: T.relations.comment })
    links.createLink({ typeGuid: ready('associated'), from: code(money), to: code(career) })
    // The attribute the project came with (the cases add theirs after it).
    links.createLink({ typeGuid: ready('associated'), from: code(money), to: { kind: 'category', guid: tags.getState().categories[0].guid } })
    links.createLink({ typeGuid: links.createLinkType(T.relations.custom, 'directed'), from: code(money), to: code(routine) })
    tool.openCodeTool('relations', money.guid)
    await waitFor(() => document.querySelector('.labiia-links-dialog'), 'the relations of the code')
    await shot('relacoes-do-codigo')
    tool.closeCodeTool()
  })
  // One type of record and one record for each interview, resting on the
  // passage about money and work that interview has.
  let records = null
  async function makeRecords() {
    if (records) return records
    const edit = await appModule('labiia/records/edit.ts')
    const docs = (await appModule('stores/document-store.ts')).useDocumentStore
    const { money } = await projectCodes()
    const R = T.record
    const fields = R.fields.map((name, i) => ({ guid: crypto.randomUUID().toUpperCase(), name, type: i === 0 ? 'longtext' : i === 1 ? 'list' : 'text', cardinality: 'one', ...(i === 1 ? { listOptions: R.options } : {}) }))
    const typeGuid = edit.createRecordType({ name: R.type, description: R.description, fields })
    const found = docs.getState().sources
      .filter((s) => s.name !== G?.name)
      .flatMap((s) => s.selections.filter((x) => x.codings.some((c) => c.codeGuid === money.guid)).map((x) => ({ source: s, selection: x })))
      .sort((a, b) => a.source.name.localeCompare(b.source.name))
    const made = R.rows.map((row, i) => {
      const { source, selection } = found[i]
      const values = Object.fromEntries(row.flatMap((v, at) => v === '' ? [] : [[fields[at].guid, v === null ? { state: 'missing' } : { state: 'filled', values: [v] }]]))
      const text = docs.getState().sourceContents[source.guid].slice(selection.startPosition, selection.endPosition)
      return edit.createRecord({
        typeGuid, values, about: { kind: 'document', sourceGuid: source.guid },
        passages: [{ sourceGuid: source.guid, selectionGuid: selection.guid, start: selection.startPosition, end: selection.endPosition, text }]
      })
    })
    records = { docs, typeGuid, made, firstDocument: found[0].source.guid }
    return records
  }
  await step('records form', async () => {
    const { docs, made, firstDocument } = await makeRecords()
    const store = await appModule('labiia/records/records-store.ts')
    docs.getState().viewDocument(firstDocument)
    const show = await waitFor(() => [...document.querySelectorAll('[data-record-toggle]')].find(visible), 'the button that shows records')
    if (show.getAttribute('aria-pressed') !== 'true') press(show)
    store.openRecord(made[0])
    await waitFor(() => document.querySelector('.labiia-record-form'), 'the form of the record')
    await shot('ficha-formulario')
    store.closeRecordForm()
  })
  await step('records table', async () => {
    const { typeGuid } = await makeRecords()
    const store = await appModule('labiia/records/records-store.ts')
    store.openRecordsTable(typeGuid)
    await waitFor(() => document.querySelector('[aria-labelledby="labiia-records-table-title"]'), 'the table of records')
    await shot('tabela-de-fichas')
    store.closeRecordsTable()
  })
  // Data protection, the team's screens and the history. None of them writes
  // over a document; masking and the history come late because they add to
  // what the earlier pictures would otherwise show.
  const words = async () => (await appModule('i18n/index.ts')).t
  const dialogOf = (selector, what) => waitFor(() => document.querySelector(selector), what)
  const ribbonButton = async (tab, id) => {
    await ribbonTab(tab)
    press(await waitFor(() => { const b = document.querySelector(`.ribbon-btn[data-ribbon-id="${id}"]`); return visible(b) && b }, id))
  }
  const openInterview = async () => {
    press(await waitFor(() => leaf(W.firstInterview), 'the first interview'), true)
    await sleep(1500)
  }
  await step('text edit', async () => {
    const t = await words()
    await openInterview()
    press(await waitFor(() => button(t('labiia.textEdit.button')), 'Edit text'))
    await waitFor(() => document.querySelector('.labiia-text-edit-field'), 'the text field')
    await shot('editar-texto')
    // Nothing was typed, so cancelling asks nothing.
    press(button(t('common.cancel'), document.querySelector('.labiia-text-edit-bar')))
    await sleep(500)
  })
  await step('similar terms', async () => {
    const t = await words()
    await openInterview()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true }))
    const field = await waitFor(() => document.querySelector(`input[placeholder="${t('find.placeholder')}"]`), 'Find')
    const find = field.closest('.modal-overlay')
    type(field, T.team.similar)
    await sleep(300)
    press(await waitFor(() => button(t('labiia.similar.open'), find), 'Similar terms'))
    const dialog = await waitFor(() => document.querySelector('.similar-terms'), 'the similar terms')
    await waitFor(() => dialog.querySelector('.similar-sense'), 'the suggestions', 2 * 60 * 1000)
    await shot('termos-parecidos')
    press(button(t('common.cancel'), dialog))
    await sleep(300)
    // A click on the dimmed window closes Find.
    find.click()
    await sleep(500)
  })
  await step('new codes', async () => {
    await ribbonButton(W.analyses, 'new-codes')
    await waitFor(() => [...document.querySelectorAll('.labiia-newcodes-chart')].find(visible), 'the figure of new codes')
    await shot('codigos-novos')
  })
  await step('dictionary', async () => {
    const t = await words()
    await ribbonButton(W.lexical, 'dictionary')
    const tab = await waitFor(() => [...document.querySelectorAll('.labiia-dictionary')].find(visible), 'the dictionary tab')
    const write = async (el, text) => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(200)
    }
    press(button(t('labiia.dictionary.addCategory'), tab))
    await sleep(300)
    for (const [i, { name, terms }] of W.tools.dictionary.entries()) {
      await write(tab.querySelectorAll('.labiia-dictionary-name input')[i], name)
      await write(tab.querySelectorAll('.labiia-dictionary-category textarea')[i], terms)
    }
    press(await waitFor(() => { const b = tab.querySelector('.lex-run'); return b && !b.disabled && b }, 'Run'))
    await waitFor(() => tab.querySelector('.labiia-dictionary-grid .labiia-grid-body-row'), 'the table')
    tab.querySelector('.labiia-dictionary-categories').scrollIntoView({ block: 'start' })
    await shot('dicionario')
  })
  await step('reconcile', async () => {
    const t = await words()
    const virtual = await appModule('labiia/agreement/virtual-coders.ts')
    const load = await appModule('components/Analysis/intercoder/load-coders.ts')
    const docs = (await appModule('stores/document-store.ts')).useDocumentStore
    const { money, reading, routine } = await projectCodes()
    const all = (await appModule('stores/code-store.ts')).useCodeStore.getState().codes
    const [teachers, friends] = all[1].children
    // A second coder made up in memory: the project's own codings, some left
    // out, some under another code and some shorter.
    virtual.registerVirtualCoders(() => [{
      id: 'manual', label: T.team.coder, description: T.team.about,
      load: () => {
        const base = load.openProjectCoder()
        let n = 0
        const change = (s) => {
          n++
          if (n % 5 === 1) return { ...s, codings: [] }
          if (n % 5 === 2) return { ...s, codings: s.codings.map((c) => ({ ...c, codeGuid: friends.guid })) }
          if (n % 5 === 3) return { ...s, endPosition: s.startPosition + Math.ceil((s.endPosition - s.startPosition) / 2) }
          return s
        }
        return { ...base, id: 'virtual:manual', label: T.team.coder, filePath: null, sources: base.sources.map((s) => ({ ...s, selections: s.selections.map(change) })) }
      }
    }])
    await ribbonButton(W.analyses, 'intercoder-agreement')
    press(await waitFor(() => [...document.querySelectorAll(`button[aria-label="${t('labiia.agreement.addCoderNamed', { name: T.team.coder })}"]`)].find(visible), 'the second coder'))
    // The pane by its number too: the window behind has a "Documents" title.
    const drop = async (pane, number, mime, value) => {
      const title = await waitFor(() => [...document.querySelectorAll('span')].find((x) => visible(x) && x.textContent.trim() === t(pane) && x.previousElementSibling?.textContent === number), pane)
      const dataTransfer = new DataTransfer()
      dataTransfer.setData(mime, JSON.stringify(value))
      for (const name of ['dragover', 'drop']) title.dispatchEvent(new DragEvent(name, { bubbles: true, cancelable: true, dataTransfer }))
      await sleep(500)
    }
    const interviews = docs.getState().sources.filter((s) => s.selections.length && s.name !== G?.name).map((s) => s.guid)
    await drop('intercoder.paneDocuments', '2', 'application/x-magnolia-docs', interviews)
    await drop('intercoder.paneCodes', '3', 'application/x-magnolia-codes', [reading, routine, teachers, friends, money].map((c) => ({ guid: c.guid })))
    press(await waitFor(() => button(t('labiia.agreement.resolve')), 'Resolve differences', 60 * 1000))
    const dialog = await dialogOf('[aria-labelledby="labiia-reconcile-title"]', 'the differences')
    await shot('resolver-divergencias')
    press(button(t('common.close'), dialog))
    await sleep(500)
  })
  await step('masking', async () => {
    const redaction = await appModule('labiia/redaction/index.ts')
    const screen = await appModule('labiia/redaction/MaskingDialog.tsx')
    const t = await words()
    redaction.setSensitive([(await projectCodes()).money.guid], true)
    redaction.setTerms(T.team.masked.map(([text, replacement]) => ({ text, replacement })))
    screen.openMasking()
    const dialog = await dialogOf('.labiia-masking', 'the masking window')
    await shot('mascaramento')
    press(button(t('labiia.redaction.screen.close'), dialog))
    await sleep(500)
  })
  await step('ai preview', async () => {
    const t = await words()
    await ribbonButton(W.ai, 'ai-thematic')
    const open = await waitFor(() => button(t('labiia.ai.preview.open')), 'See what will be sent')
    const spec = open.closest('.modal-overlay') ?? document
    press(open)
    const dialog = await dialogOf(`[aria-label="${t('labiia.ai.preview.title')}"]`, 'what will be sent')
    await sleep(1500)
    await shot('o-que-sera-enviado')
    press(button(t('labiia.ai.preview.close'), dialog))
    await sleep(500)
    press(button(t('labiia.ai.spec.cancel'), spec))
    await sleep(500)
  })
  await step('ai quick', async () => {
    const t = await words()
    await ribbonButton(W.ai, 'ai-thematic')
    const quick = await waitFor(() => button(t('labiia.ai.spec.depthQuick')), 'the Quick depth')
    const spec = quick.closest('.modal-overlay') ?? document
    press(quick)
    // The service and model below depend on the computer: the picture ends at what Quick does.
    const help = await waitFor(() => leaf(t('labiia.ai.spec.depthQuickHelp')), 'what Quick does')
    help.scrollIntoView({ block: 'end' })
    await shot('analise-tematica-rapida')
    press(button(t('labiia.ai.spec.cancel'), spec))
    await sleep(500)
  })
  // Each guided method, on the choices only it has.
  const method = async (id, lead, picture) => {
    const t = await words()
    await ribbonButton(W.ai, id)
    const reach = await waitFor(() => leaf(t(lead)), 'the choices of the method')
    const spec = reach.closest('.modal-overlay') ?? document
    // The service and model below depend on the computer: the picture ends at how far the method goes.
    reach.scrollIntoView({ block: 'end' })
    await shot(picture)
    press(button(t('labiia.ai.spec.cancel'), spec))
    await sleep(500)
  }
  await step('grounded theory', () => method('ai-grounded', 'labiia.ai.spec.tf.reach', 'teoria-fundamentada'))
  await step('discourse analysis', () => method('ai-discourse', 'labiia.ai.spec.ad.reach', 'analise-do-discurso'))
  await step('transparency', async () => {
    const t = await words()
    await ribbonButton(W.analyses, 'transparency')
    const dialog = await dialogOf('.labiia-transparency', 'the transparency report')
    await shot('relatorio-de-transparencia')
    press(button(t('common.close'), dialog))
    await sleep(500)
  })
  await step('history', async () => {
    await ribbonButton(W.analyses, 'code-history')
    const dialog = await dialogOf('.labiia-history', 'the history')
    await waitFor(() => dialog.querySelectorAll('.labiia-timeline-row').length > 1, 'the entries of the history')
    await shot('historico-linha-do-tempo')
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await sleep(500)
  })
  await step('restore points', async () => {
    const t = await words()
    const points = await appModule('labiia/snapshots/RestorePointsDialog.tsx')
    points.openRestorePoints()
    const dialog = await dialogOf('.labiia-history', 'the restore points')
    const label = await waitFor(() => dialog.querySelector(`input[aria-label="${t('labiia.snapshots.labelField')}"]`), 'the label field')
    type(label, T.team.restoreLabel)
    await sleep(300)
    press(button(t('labiia.snapshots.create'), dialog))
    await waitFor(() => dialog.querySelector('.labiia-history-table tbody tr'), 'the new point', 60 * 1000)
    await sleep(1000)
    hidePaths(dialog)
    await shot('pontos-de-restauracao')
    press(button(t('common.close'), dialog))
    await sleep(500)
  })
  // Last: it adds a recording to the project.
  await step('transcription', async () => {
    const t = await words()
    const { speechApi } = await appModule('labiia/transcription/api.ts')
    const { sourceTypeFromExtension } = await appModule('utils/format-registry.ts')
    const docs = (await appModule('stores/document-store.ts')).useDocumentStore
    await call('automation_grant', { path: W.recordingPath })
    const [file] = await window.api.readTextFiles([W.recordingPath])
    if (file.error) throw new Error(file.error)
    const guid = docs.getState().addSource(file.name, file.content, sourceTypeFromExtension(file.extension), file.formatting)
    docs.getState().viewDocument(guid)
    // The same computer in every picture, and answers written beforehand:
    // no model is downloaded, and nobody's voice is needed.
    const real = await speechApi.status()
    const computer = { memory: 16e9, cores: 10, free: 200e9 }
    let installed = false
    speechApi.status = async () => ({ computer, models: real.models.map((m) => ({ ...m, installed, download: installed ? 0 : m.download })) })
    speechApi.download = async () => { installed = true }
    speechApi.run = async () => W.speech.result
    // Times as a reader sees them the first time, not as learnt from earlier runs here.
    const paceKey = 'labiia.transcription.pace'
    const pace = localStorage.getItem(paceKey)
    localStorage.removeItem(paceKey)
    await ribbonButton(W.ai, 'ai-transcribe')
    const dialog = await dialogOf('.labiia-speech', 'the transcription window')
    await waitFor(() => dialog.querySelector('.speech-badge'), 'the recommended model')
    await shot('transcrever-gravacao')
    press(await waitFor(() => button(t('labiia.transcription.downloadAndTranscribe'), dialog), 'Download and transcribe'))
    await waitFor(() => dialog.querySelectorAll('.speech-person input').length === 2, 'the two voices', 3 * 60 * 1000)
    for (const [i, name] of W.speech.names.entries()) type(dialog.querySelectorAll('.speech-person input')[i], name)
    await shot('transcrever-conferir')
    if (pace === null) localStorage.removeItem(paceKey)
    else localStorage.setItem(paceKey, pace)
    press(button(t('labiia.transcription.use'), dialog))
    await sleep(500)
  })
  await step('captions', async () => {
    const { sourceTypeFromExtension } = await appModule('utils/format-registry.ts')
    const { toLines, toTranscript } = await appModule('labiia/transcription/lines.ts')
    const docs = (await appModule('stores/document-store.ts')).useDocumentStore
    await call('automation_grant', { path: W.videoPath })
    const [file] = await window.api.readTextFiles([W.videoPath])
    if (file.error) throw new Error(file.error)
    const guid = docs.getState().addSource(file.name, file.content, sourceTypeFromExtension(file.extension), file.formatting)
    const { content, lineTimes } = toTranscript(toLines(W.speech.result.blocks, W.speech.result.turns), W.speech.names)
    docs.getState().updateSourceContent(guid, content)
    docs.getState().updateLineTimes(guid, lineTimes)
    docs.getState().viewDocument(guid)
    const player = await waitFor(() => [...document.querySelectorAll('.video-frame video')].find((v) => visible(v) && v.readyState >= 2), 'the video')
    player.muted = true
    // Once open, the viewer goes to where the video was last left: move only after that.
    await sleep(2000)
    const at = Object.values(lineTimes)[5]
    player.currentTime = at + 0.3
    // Played, not only moved: the line being said is marked as the recording goes.
    await player.play()
    await waitFor(() => player.currentTime > at + 0.8 && document.querySelector('.speech-caption') && document.querySelector('.transcript-coding-area [data-playing="true"]'), 'the caption and its line')
    player.pause()
    await sleep(500)
    if (player.currentTime < at || !document.querySelector('.speech-caption')) throw new Error(`the video went to ${player.currentTime}`)
    await shot('legenda-e-texto')
  })
  await log('DONE')
  await call('automation_quit')
})()
