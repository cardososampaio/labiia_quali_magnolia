// What the program does around an AI and around the order of the coding work,
// with the AI service replaced by the test: the figure and table of new codes
// per document; "Fill with AI" for attributes and records (what will be sent
// is shown first, with names replaced and sensitive passages covered, and
// only proposals come back); approving one or all, undone with one Ctrl+Z;
// and a finished content analysis as one more coder in the agreement.
// No service is ever reached: every call that would leave the program is
// answered here.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const tags = (await t.module('stores/tag-store')).useTagStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const ai = (await t.module('stores/ai-store')).useAiStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const redaction = await t.module('labiia/redaction/index')
  const records = await t.module('labiia/records/edit')
  const { createValueIndex } = await t.module('labiia/attributes/attribute-grid-model')
  const { subjectKey } = await t.module('labiia/attributes/subjects')
  const { snapshotApi } = await t.module('labiia/snapshots/api')
  const aiState = await t.module('labiia/ai/ai-project-state')
  const { unitHash } = await t.module('labiia/ai/ac-units')
  const { t: tr } = await t.module('i18n/index')

  const asked = []
  window.api.askConfirm = async (message) => { asked.push(message); return true }
  window.api.showMessage = async (message) => { asked.push(message) }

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
  const named = (label, root = document) => shown(`button[aria-label="${label}"]`, root)[0]
  const dialog = () => shown('[role="dialog"]').pop()
  const set = (el, value) => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  }
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
  const undo = async () => { key(document.body, 'z', { code: 'KeyZ', ctrlKey: true }); await t.sleep(900) }
  const byName = (name) => docs.getState().sources.find((s) => s.name === name)
  const codeByName = (name) => codes.getState().flatCodes().find((c) => c.name === name)
  const tab = (label) => shown('.ribbon-tab').find((e) => text(e) === label)
  const ribbon = async (tabLabel, id) => {
    t.press(tab(tabLabel))
    const b = await t.until(() => shown(`.ribbon-btn[data-ribbon-id="${id}"]`)[0], 4000)
    if (!b) throw new Error(`no ribbon button ${id}: ${shown('.ribbon-btn').map((e) => e.dataset.ribbonId).join()}`)
    return b
  }
  const people = ['Ana', 'Ben', 'Chen', 'Dee']
  const interview = (p) => byName(`Interview - ${p}.txt`)

  await t.call('automation_set_size', { width: 1366, height: 768 })
  await t.sleep(500)

  // ── New codes per document ──────────────────────────────────────────
  // Dee was coded first and Chen's codings come from a program that keeps no date.
  const dated = (guid, change) => docs.setState({
    sources: docs.getState().sources.map((s) => (s.guid !== guid ? s : {
      ...s, selections: s.selections.map((x) => ({ ...x, codings: x.codings.map(change) }))
    }))
  })
  const newCodesButton = await ribbon(tr('labiia.ribbon.tabAnalyses'), 'new-codes')
  t.press(newCodesButton)
  const tabOf = () => shown('.labiia-clustering-shell')[0]
  await t.until(() => tabOf()?.querySelector('.labiia-newcodes-chart svg'), 10000)
  const tableRows = () => shown('.labiia-newcodes-table [role="row"]', tabOf()).map(text).filter((r) => r.includes('Interview') || r.includes('Survey'))
  await t.sleep(500)
  t.log('new codes: ' + tableRows().join(' || '))
  t.check('the documents come in the order they were first coded', tableRows()[0]?.includes('Ana') && tableRows()[1]?.includes('Ben') && tableRows().length === 5, tableRows().join(' || '))
  t.check('each says which codes appeared in it first', ['Rent', 'Debt', 'Wellbeing', 'Belonging'].every((c) => tableRows()[0]?.includes(c)) && tableRows()[1]?.includes('Money'), tableRows().slice(0, 2).join(' || '))
  t.check('and says it is not saturation', text(tabOf()).includes(tr('labiia.newCodes.notSaturation')))
  await both('new-codes')

  dated(interview('Dee').guid, (c) => ({ ...c, creationDateTime: '2020-01-01T00:00:00Z' }))
  dated(interview('Chen').guid, ({ creationDateTime: _gone, ...c }) => c)
  await t.sleep(800)
  t.check('coded earlier, Dee comes first and the codes move with it', tableRows()[0]?.includes('Dee') && tableRows()[0]?.includes('Money') && tableRows()[1]?.includes('Ana') && !tableRows()[1]?.includes('Belonging'), tableRows().join(' || '))
  t.check('a document with no date goes to the end, and is said', tableRows().at(-1)?.includes('Chen') && text(tabOf()).includes(tr('labiia.newCodes.undatedNotice', { count: 1 })), tableRows().join(' || '))
  await shot('new-codes-reordered')

  const figures = []
  const exportSvg = window.api.exportSvg
  window.api.exportSvg = async (content, name) => { figures.push({ content, name }) }
  t.press(button(tr('analysis.exportSvg'), tabOf()))
  await t.sleep(500)
  t.check('the figure is exported as SVG, with the documents in the same order', figures[0]?.content.startsWith('<svg') && figures[0].content.indexOf('Dee') < figures[0].content.indexOf('Ana'), String(figures[0]?.name))
  window.api.exportSvg = exportSvg
  const tablesOut = []
  const exportTable = window.api.labiiaExportTable
  window.api.labiiaExportTable = async (request) => { const result = await exportTable(request); tablesOut.push({ request, result }); return result }
  t.press(shown('.labiia-newcodes-table button', tabOf()).find((b) => text(b).startsWith(tr('common.export'))))
  t.press(await t.until(() => shown('[role="menuitem"]').find((b) => text(b).includes('CSV')), 3000))
  await t.until(() => tablesOut.length === 1, 15000)
  t.check('the table is exported as CSV', !!tablesOut[0]?.result?.path && tablesOut[0].request.csv.includes('Interview - Dee.txt'), JSON.stringify(tablesOut[0]?.result))
  t.press(button(tr('common.close'), tabOf()))
  await t.sleep(600)

  // ── A simulated AI service ──────────────────────────────────────────
  const sent = []
  const seen = []
  const never = (name) => async () => { throw new Error(`the test never calls ${name}`) }
  let filesOf = {}
  /** A line of the material that can be quoted back as it is. */
  const quotable = (prompt) => prompt.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#') && !l.includes('[') && !l.includes('█') && l.split(' ').length > 3 && prompt.indexOf(l) > prompt.indexOf('### ')) ?? ''
  window.api.ai = {
    ...window.api.ai,
    keyStatus: async () => [{ service: 'openai', saved: true }],
    chatgptStatus: async () => null,
    settingsGet: async () => ({ ollamaUrl: '', firstSendSeen: [...seen] }),
    settingsSet: async (patch) => { if (patch.firstSendSeen) seen.splice(0, seen.length, ...patch.firstSendSeen); return {} },
    listModels: async () => [{ id: 'modelo-simulado' }],
    complete: async (model, system, prompt) => {
      sent.push({ model, system, prompt })
      const fields = [...system.matchAll(/^(F\d+) \| /gm)].map((m) => m[1])
      // About Dee it cites something the text does not say.
      const quote = prompt.includes('two children') ? 'a sentence that is nowhere in the text' : quotable(prompt)
      return JSON.stringify({ fields: fields.map((id) => ({ id, values: ['Curitiba'], quote })) })
    },
    analysisReadAll: async (_id, path) => { if (filesOf[path] === undefined) throw new Error('not-found'); return filesOf[path] },
    setKey: never('setKey'), deleteKey: never('deleteKey'), testConnection: never('testConnection'),
    goUsage: never('goUsage'), chatgptLogin: never('chatgptLogin'), runStart: never('runStart')
  }

  // Names to replace and a sensitive code to cover.
  redaction.setTerms([{ text: 'Ana', replacement: 'Pessoa 1' }, { text: 'Ben', replacement: 'Pessoa 2' }])
  redaction.setSensitive([codeByName('Debt').guid], true)
  const city = tags.getState().createCategory('City', 'text')
  await t.sleep(300)

  // ── Attributes: filled with AI from the grid ────────────────────────
  t.press(await ribbon(tr('toolbar.tabHome'), 'attribute-grid'))
  const grid = () => document.querySelector('[aria-labelledby="labiia-attribute-grid-title"]')
  await t.until(() => grid(), 8000)
  t.press(button(tr('labiia.ai.fill.open'), grid()))
  const fillBox = () => shown(`[role="dialog"][aria-label="${tr('labiia.ai.fill.title')}"]`)[0]
  await t.until(() => fillBox(), 5000)
  t.check('filling with AI opens with the keyboard inside', fillBox().contains(document.activeElement), document.activeElement?.outerHTML.slice(0, 100))
  const checkbox = (label, root) => shown('label', root).find((l) => text(l) === label)?.querySelector('input')
  t.press(checkbox('Student type', fillBox()))
  await t.until(() => text(fillBox()).includes('openai') || shown('select', fillBox()).length > 0, 5000)
  await t.sleep(500)
  t.check('it says how many calls it takes', /\d/.test(text(shown('p[role="status"]', fillBox()).at(-1))), text(fillBox()).slice(0, 400))
  await both('fill-setup')

  t.press(button(tr('labiia.ai.fill.preview'), fillBox()))
  const previewBox = () => shown('.labiia-ai-preview')[0]
  await t.until(() => previewBox(), 5000)
  t.check('seeing what will be sent sends nothing', sent.length === 0)
  const chooser = previewBox().querySelector(`select[aria-label="${tr('labiia.ai.preview.document')}"]`)
  const previews = []
  for (let i = 0; i < chooser.options.length; i++) {
    set(chooser, String(i))
    await t.sleep(150)
    previews.push(chooser.options[i].textContent + '\n' + previewBox().querySelector('[data-testid="preview-text"]').textContent)
  }
  const material = previews.join('\n')
  t.check('names are covered in what would be sent', previews.length === 4 && material.includes('Interview - ███.txt') && !/\bAna\b|\bBen\b/.test(material), previews.length + ' ' + material.slice(0, 200).replace(/\n/g, ' / '))
  t.check('and the passages of the sensitive code are covered', material.includes('█') && !material.includes('student debt keeps growing') && !material.includes('The debt worries me'))
  set(chooser, '0')
  await both('fill-preview')
  key(previewBox(), 'Escape')
  await t.sleep(300)
  t.check('Escape closes what will be sent, not the window behind', !previewBox() && !!fillBox())
  t.check('and the keyboard is back in the window', fillBox().contains(document.activeElement), document.activeElement?.outerHTML.slice(0, 100))
  const controls = shown('button:not([disabled]), input, select', fillBox())
  controls[0].focus()
  key(controls[0], 'Tab', { shiftKey: true })
  t.check('Tab stays inside the window', document.activeElement === controls.at(-1), document.activeElement?.outerHTML.slice(0, 100))
  key(document.activeElement, 'Escape')
  await t.sleep(300)
  t.check('Escape closes it and the keyboard goes back to the grid', !fillBox() && !!grid() && document.activeElement === grid().querySelector('[role="grid"]'), document.activeElement?.outerHTML.slice(0, 100))
  t.press(button(tr('labiia.ai.fill.open'), grid()))
  await t.until(() => fillBox(), 5000)
  t.press(checkbox('Student type', fillBox()))
  await t.sleep(800)

  t.press(button(tr('labiia.ai.fill.run'), fillBox()))
  const notice = () => shown('.labiia-ai-first-send')[0]
  await t.until(() => notice(), 5000)
  t.check('the first send to a service is announced, before anything is sent', !!notice() && sent.length === 0)
  t.press(shown('.modal-actions button', notice()).at(-1))
  await t.until(() => button(tr('labiia.ai.fill.openViewer'), fillBox()), 20000)
  const out = sent.map((s) => s.system + '\n' + s.prompt).join('\n')
  t.check('what was sent has the names replaced and the passages covered', sent.length >= 4 && !/\bAna\b|\bBen\b/.test(out) && !out.includes('student debt keeps growing') && !out.includes('The debt worries me'), String(sent.length))
  const values = () => {
    const index = createValueIndex()(tags.getState().tags).get(city)
    return Object.fromEntries(people.map((p) => [p, index?.values.get(subjectKey({ kind: 'document', sourceGuid: interview(p).guid })) ?? []]))
  }
  t.check('nothing was written: only proposals', Object.values(values()).every((v) => v.length === 0), JSON.stringify(values()))
  await shot('fill-done')
  t.press(button(tr('labiia.ai.fill.openViewer'), fillBox()))
  await t.sleep(800)
  t.check('the grid closes and the Viewer shows', !grid() && !!button(tr('ai.review.approveAll')))

  // ── The Viewer: one, then all ───────────────────────────────────────
  const listView = shown('button, [role="radio"]').find((b) => text(b) === tr('ai.review.viewList'))
  t.press(listView)
  await t.sleep(400)
  const pending = () => ai.getState().proposals.filter((p) => p.status === 'pending')
  const count = pending().length
  const approveButtons = () => shown(`button[aria-label="${tr('ai.review.approve')}"]`)
  t.check('one proposal for each document read', count >= 4 && approveButtons().length === count, `${count} / ${approveButtons().length}`)
  await both('viewer')
  t.press(approveButtons()[0])
  await t.sleep(800)
  const approvedFirst = people.filter((p) => values()[p].length)
  t.check('approving one writes only that one', approvedFirst.length + (count - pending().length - approvedFirst.length) === 1 && pending().length === count - 1, JSON.stringify(values()))

  const points = async () => (await snapshotApi.list(project.getState().filePath)).points
  const beforeAll = JSON.stringify(values())
  const flagged = () => pending().filter((p) => p.change.problem).length
  const toSkip = flagged()
  t.check('the answer with a quote that is not in the text is marked', toSkip === 1, JSON.stringify(pending().map((p) => p.change.problem)))
  t.press(button(tr('ai.review.approveAll')))
  await t.until(() => pending().length === toSkip, 30000)
  await t.sleep(600)
  t.check('approving all leaves the marked one to be decided', pending().length === toSkip && ['Ana', 'Ben', 'Chen'].every((p) => values()[p][0] === 'Curitiba') && values().Dee.length === 0, JSON.stringify(values()))
  const automatic = (await points()).filter((p) => p.automatic)
  t.check('a restore point was made before writing many at once', automatic.length === 1 && automatic[0].label === tr('labiia.snapshots.reason.approveAll'), JSON.stringify(automatic))
  await undo()
  t.check('one Ctrl+Z undoes what "approve all" wrote, and only that', JSON.stringify(values()) === beforeAll, JSON.stringify(values()))

  // ── Records: filled with AI ─────────────────────────────────────────
  records.createRecordType({ name: 'Profile', fields: [{ guid: 'field-city', name: 'Home town', type: 'text', description: 'Where the person lives' }] })
  await t.sleep(300)
  const panelToggle = await ribbon(tr('toolbar.tabView'), 'panel-records')
  if (!named(tr('labiia.ai.fill.open'))) t.press(panelToggle)
  const panelFill = await t.until(() => named(tr('labiia.ai.fill.open')), 5000)
  if (!panelFill) throw new Error(`no fill button in the records panel: ${shown('button[aria-label]').map((b) => b.getAttribute('aria-label')).join(' | ').slice(0, 700)}`)
  t.press(panelFill)
  await t.until(() => fillBox(), 5000)
  t.press(checkbox('Interview - Ana.txt', fillBox()))
  await t.sleep(500)
  const sentBefore = sent.length
  t.press(button(tr('labiia.ai.fill.run'), fillBox()))
  await t.until(() => button(tr('labiia.ai.fill.openViewer'), fillBox()), 20000)
  t.check('the service already announced is not announced again', sent.length === sentBefore + 1 && !/\bAna\b/.test(sent.at(-1).prompt), String(sent.length - sentBefore))
  t.press(button(tr('labiia.ai.fill.openViewer'), fillBox()))
  await t.sleep(800)
  const recordProposal = () => ai.getState().proposals.find((p) => p.change.type === 'fillRecord' && p.status === 'pending')
  t.check('the record arrives as a proposal', !!recordProposal() && state.getState().data.records.length === 0)
  await shot('viewer-record')
  t.press(approveButtons().at(-1))
  await t.until(() => state.getState().data.records.length === 1, 5000)
  t.check('approving it creates the record with the value', state.getState().data.records[0]?.values['field-city']?.values?.[0] === 'Curitiba', JSON.stringify(state.getState().data.records[0]?.values))
  await undo()
  t.check('and Ctrl+Z removes it', state.getState().data.records.length === 0, JSON.stringify(state.getState().data.records))

  // ── A finished content analysis as one more coder ───────────────────
  const ana = interview('Ana')
  const content = docs.getState().sourceContents[ana.guid]
  const paragraphs = []
  for (let at = 0; at < content.length;) {
    let end = content.indexOf('\n', at)
    if (end < 0) end = content.length
    if (end > at) paragraphs.push({ start: at, end, text: content.slice(at, end) })
    at = end + 1
  }
  const rows = (list) => list.map((r) => JSON.stringify(r)).join('\n') + '\n'
  const k1 = codeByName('Wellbeing').guid
  const k2 = codeByName('Belonging').guid
  filesOf = {
    'labiia-manifesto.json': JSON.stringify({ mode: 'project', anonymize: false }),
    'programa/livro-de-categorias.json': JSON.stringify([
      { ref: 'K1', codeGuid: k1, name: 'Wellbeing', examplesPos: [], examplesNeg: [] },
      { ref: 'K2', codeGuid: k2, name: 'Belonging', examplesPos: [], examplesNeg: [] }
    ]),
    'programa/unidades.jsonl': rows(paragraphs.map((p, i) => ({ unitId: `U${i + 1}`, sourceGuid: ana.guid, start: p.start, end: p.end, hash: unitHash(p.text) }))),
    'classificacoes.jsonl': rows(paragraphs.map((p, i) => ({ unitId: `U${i + 1}`, status: 'ok', categories: i === 1 ? ['K1', 'K2'] : [] })))
  }
  const analysis = { id: 'a1', kind: 'ac', createdAt: '2026-01-02T10:00:00Z', service: 'openai', model: 'modelo-simulado', question: 'How do students feel?', status: 'done', anonymize: false, proposalsDelivered: true }
  aiState.useAiState.setState({ owner: aiState.projectKey(project.getState()), ai: { projectId: 'x', analyses: [analysis] } })
  await t.sleep(300)

  t.press(await ribbon(tr('labiia.ribbon.tabAnalyses'), 'intercoder-agreement'))
  const addCoder = await t.until(() => shown('button').find((b) => (b.getAttribute('aria-label') ?? '').includes('How do students feel?')), 10000)
  t.check('the finished content analysis is offered as a coder', !!addCoder, shown('button[aria-label]').map((b) => b.getAttribute('aria-label')).slice(0, 30).join(' | '))
  t.press(addCoder)
  const zone = (label) => shown(`[data-drop-zone][aria-label="${label}"]`)[0]
  const drop = async (label, type, value) => {
    const data = new DataTransfer()
    data.setData(type, JSON.stringify(value))
    const el = await t.until(() => zone(label), 5000)
    el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }))
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }))
    await t.sleep(500)
  }
  await drop(tr('intercoder.paneDocuments'), 'application/x-magnolia-docs', [ana.guid])
  await drop(tr('intercoder.paneCodes'), 'application/x-magnolia-codes', [{ guid: k1 }, { guid: k2 }])
  await t.sleep(1500)
  const tool = () => shown('[data-drop-zone]')[0]?.closest('.tool-tab-content, .document-viewer, main') ?? document.body
  const whole = text(tool())
  t.check('it is compared unit by unit', /%/.test(whole), whole.slice(0, 600))
  t.check('with a warning of how an AI coder is compared', whole.includes(tr('labiia.ai.coder.byUnit')) && whole.includes(tr('labiia.ai.coder.codes')), tr('labiia.ai.coder.byUnit'))
  await both('agreement-ai-coder')
}
