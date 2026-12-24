// Two coders of the same project, as a team uses it: the second one's file is
// added to the agreement tool (team.prepare.mjs writes it), attributes are
// compared, and the passages they differ on are decided one by one and in a
// group, written into the open project in one step that Undo takes back.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const { t: tr } = await t.module('i18n/index')

  // Stands in for a person answering "yes" or "no" in the native boxes.
  const asked = []
  let answer = true
  window.api.askConfirm = async (message) => { asked.push(message); return answer }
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
  const dialog = () => shown('[role="dialog"]').pop()
  const set = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  }
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
  const undoRedo = async (redo) => { key(document.body, 'z', { code: 'KeyZ', ctrlKey: true, shiftKey: !!redo }); await t.sleep(700) }
  const source = (name) => docs.getState().sources.find((s) => s.name === name)
  const codeByName = (name) => codes.getState().flatCodes().find((c) => c.name === name)
  /** What each code marks in a document, as the words themselves. */
  const coded = (documentName, codeName) => {
    const s = source(documentName)
    const points = Array.from(docs.getState().sourceContents[s.guid])
    const guid = codeByName(codeName)?.guid
    return s.selections.filter((x) => x.codings.some((c) => c.codeGuid === guid)).map((x) => points.slice(x.startPosition, x.endPosition).join('')).sort()
  }
  const everything = () => JSON.stringify([
    docs.getState().sources.map((s) => [s.name, s.selections.map((x) => [x.startPosition, x.endPosition, x.codings.map((c) => c.codeGuid).sort()]).sort()]),
    codes.getState().flatCodes().map((c) => c.name)
  ])

  await t.call('automation_set_size', { width: 1366, height: 768 })
  await t.sleep(500)

  // ── Both coders in the agreement tool ───────────────────────────────
  const second = project.getState().filePath.replace(/[^\\/]+$/, 'Bruna.qdpx')
  await t.call('automation_grant', { path: second })
  window.api.pickProjectFiles = async () => [second]
  t.press(shown('.ribbon-tab').find((e) => text(e) === tr('labiia.ribbon.tabAnalyses')))
  t.press(await t.until(() => shown('.ribbon-btn[data-ribbon-id="intercoder-agreement"]')[0], 3000))
  const add = await t.until(() => shown('button').find((b) => text(b) === tr('intercoder.addProjects')), 8000)
  t.press(add)
  t.check('the second coder is listed under the name of her file', !!(await t.until(() => shown('span').find((e) => text(e) === 'Bruna'), 15000)))

  // Documents and codes, dragged in as from their panels.
  const drop = (title, type, values) => {
    const pane = shown(`[data-drop-zone][aria-label="${title}"]`).pop()
    const data = new DataTransfer()
    data.setData(type, JSON.stringify(values))
    for (const kind of ['dragenter', 'dragover', 'drop']) pane.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data }))
  }
  const interviews = docs.getState().sources.filter((s) => s.sourceType !== 'survey').map((s) => s.guid)
  drop(tr('intercoder.paneDocuments'), 'application/x-magnolia-docs', interviews)
  const theirs = await window.api.readQdpxForCompare(second)
  const family = theirs.codes.find((c) => c.name === 'Family').guid
  drop(tr('intercoder.paneCodes'), 'application/x-magnolia-codes', [...['Money', 'Debt', 'Rent', 'Wellbeing', 'Belonging'].map((n) => codeByName(n).guid), family].map((guid) => ({ guid })))
  const resolve = await t.until(() => button(tr('labiia.agreement.resolve')), 15000)
  t.check('with two coders, documents and codes, the differences can be resolved', !!resolve)
  await t.sleep(500)
  await both('agreement-codes')

  // ── Attributes ──────────────────────────────────────────────────────
  const tabButton = (label) => shown('button, [role="radio"], [role="tab"]').find((b) => text(b) === label)
  t.press(tabButton(tr('labiia.agreement.tabAttributes')))
  const figures = await t.until(() => shown('th[scope="row"]').find((e) => text(e) === 'Student type'), 8000)
  t.check('the attribute of one value is compared', !!figures)
  const cells = () => all('td', figures.parentElement).map(text)
  t.log('attribute figures: ' + cells().join(' | '))
  const gridText = () => shown('.labiia-grid-body-row').map(text)
  t.log('differences: ' + gridText().join(' || '))
  t.check('the document classified differently is listed', gridText().some((r) => r.includes('Interview - Chen.txt') && r.includes('International') && r.includes('Domestic')), gridText().join(' || '))
  t.check('a value one of them left empty is listed, and counted as incomplete', gridText().some((r) => r.includes('Interview - Dee.txt') && r.includes('Mature') && r.includes('—')) && cells()[1] === '1', cells().join(' | '))
  await both('agreement-attributes')
  t.press(tabButton(tr('labiia.agreement.tabCodes')))
  await t.sleep(500)

  // ── Resolving ───────────────────────────────────────────────────────
  const before = everything()
  const opener = button(tr('labiia.agreement.resolve'))
  opener.focus()
  t.press(opener)
  const box = await t.until(() => dialog()?.querySelector('[role="grid"]') && dialog(), 8000)
  const grid = box.querySelector('[role="grid"]')
  t.check('the window opens with the keyboard in the list', box.contains(document.activeElement), document.activeElement?.outerHTML.slice(0, 100))
  const rows = () => shown('.labiia-grid-body-row', grid)
  t.check('seven passages differ', rows().length === 7, rows().map(text).join(' || '))
  await both('reconcile-open')

  const rowWith = (...words) => rows().find((r) => words.every((w) => text(r).includes(w)))
  const down = (el, o = {}) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...o }))
  const pick = async (...words) => {
    const row = rowWith(...words)
    if (!row) throw new Error(`no row with ${words.join(', ')}: ${rows().map(text).join(' || ')}`)
    down(row.querySelector('[role="gridcell"]'))
    await t.sleep(250)
    return row
  }
  const bulk = async (choice, reason) => {
    const select = box.querySelector('select')
    set(select, choice)
    await t.sleep(80)
    t.press(button(tr('labiia.agreement.set'), box))
    await t.sleep(200)
    if (!reason) return
    set(box.querySelector('input[type="text"]'), reason)
    await t.sleep(80)
    t.press(button(tr('labiia.agreement.setJustification'), box))
    await t.sleep(200)
  }

  // Adjusting the ends of a passage, word by word.
  await pick('Interview - Ana', 'Wellbeing')
  t.check('a single row shows the passage of each coder', text(box).includes('Bruna') && !!button('◂', box) && shown('mark', box).length > 0)
  const step = (name) => shown(`button[aria-label="${tr('labiia.agreement.' + name)}"]`, box)[0]
  step('startForward').focus()
  for (let i = 0; i < 3; i++) {
    t.press(step('startForward'))
    await t.sleep(200)
  }
  set(box.querySelector('input[type="text"]'), 'the feeling is what matters')
  await t.sleep(80)
  t.press(button(tr('labiia.agreement.setJustification'), box))
  await t.sleep(200)
  await pick('Interview - Ana', 'Wellbeing')
  await t.sleep(200)
  await both('reconcile-adjusted')

  await pick('Interview - Ana', 'Rent')
  await bulk(tr('labiia.agreement.choiceCoder', { name: 'Bruna' }))
  t.check('a coder who did not code the passage cannot be followed: it says so', text(box).includes(tr('labiia.agreement.unavailable')))
  await bulk(tr('labiia.agreement.choiceRemove'))
  await pick('Interview - Ana', 'Belonging')
  await bulk(tr('labiia.agreement.choiceCoder', { name: 'Bruna' }), 'both readings stand')
  await pick('Interview - Ben', 'Wellbeing')
  await bulk(tr('labiia.agreement.choiceRemove'))
  await pick('Interview - Ben', 'Money')
  await bulk(tr('labiia.agreement.choiceUnion'))
  await pick('Interview - Chen', 'Wellbeing')
  await bulk(tr('labiia.agreement.choiceIntersection'))
  await pick('Interview - Dee', 'Family')
  await bulk(tr('labiia.agreement.choiceCoder', { name: 'Bruna' }))
  const createBox = shown('input[type="checkbox"]', box).find((i) => text(i.parentElement).includes('Family'))
  t.check('a code the project lacks is said, and will be created', !!createBox && createBox.checked)
  t.check('all seven are decided', text(box).includes(tr('labiia.agreement.progress', { decided: 7, total: 7, pending: 7 })), text(box).slice(-300))
  // Tab stays in the window.
  const last = button(tr('labiia.agreement.write'), box)
  last.focus()
  key(last, 'Tab')
  await t.sleep(100)
  t.check('Tab past the last button stays in the window', box.contains(document.activeElement) && document.activeElement !== last, document.activeElement?.outerHTML.slice(0, 100))
  await both('reconcile-decided')

  // Leaving with decisions not yet written asks first.
  answer = false
  asked.length = 0
  key(grid, 'Escape')
  await t.sleep(400)
  t.check('Escape with decisions to write asks, and "no" keeps the window', asked.length === 1 && dialog() === box, asked.join(' | '))
  answer = true

  const events = () => state.getState().events
  const eventsBefore = events().length
  t.press(button(tr('labiia.agreement.write'), box))
  t.check('they are written', !!(await t.until(() => text(box).includes(tr('labiia.agreement.written', { count: 7 })), 20000)), text(box).slice(-300))
  const ana = 'Interview - Ana.txt'
  t.check('the adjusted passage is coded with exactly the words chosen', coded(ana, 'Wellbeing').join('|') === 'exhausted and alone', coded(ana, 'Wellbeing').join('|'))
  t.check('removing takes out what only the first coder had', !coded(ana, 'Rent').includes('Cheaper housing near campus'), coded(ana, 'Rent').join('|'))
  t.check('"as Bruna" brings what only she had', coded(ana, 'Belonging').includes("students' union could run more social events"), coded(ana, 'Belonging').join('|'))
  t.check('removing one code leaves the other on the same words', !coded('Interview - Ben.txt', 'Wellbeing').includes('The debt worries me every day') && coded('Interview - Ben.txt', 'Debt').includes('The debt worries me every day'))
  t.check('the union covers both passages', coded('Interview - Ben.txt', 'Money').join('|') === 'I skip meals at the end of the month, and that', coded('Interview - Ben.txt', 'Money').join('|'))
  t.check('the intersection keeps only the shared words', coded('Interview - Chen.txt', 'Wellbeing').includes('I felt alone') && !coded('Interview - Chen.txt', 'Wellbeing').includes('At first I felt alone'), coded('Interview - Chen.txt', 'Wellbeing').join('|'))
  t.check('the new code is made and marks the words', coded('Interview - Dee.txt', 'Family').join('|') === 'with two children', coded('Interview - Dee.txt', 'Family').join('|'))
  const written = events().slice(eventsBefore).filter((e) => e.scope === 'reconcile')
  t.check('each decision is in the history, with its reason and no text of the documents',
    written.length === 7 && written.some((e) => e.justification === 'the feeling is what matters') && written.some((e) => e.justification === 'both readings stand') && !JSON.stringify(written).includes('exhausted'),
    JSON.stringify(written.map((e) => [e.action, e.target.name, e.justification])))
  const point = events().slice(eventsBefore).find((e) => e.scope === 'snapshot')
  t.check('a restore point is taken before writing many', !!point, events().slice(eventsBefore).map((e) => e.scope + ':' + e.action).join())
  t.check('the list says they are written', rows().every((r) => text(r).includes(tr('labiia.agreement.status.done'))), rows().map(text).join(' || '))
  await both('reconcile-written')

  const after = everything()
  key(grid, 'Escape')
  await t.sleep(400)
  t.check('with nothing pending, Escape closes without asking', !dialog() && asked.length === 1, asked.join(' | '))
  t.check('and the keyboard goes back to the button that opened it', document.activeElement === opener, document.activeElement?.outerHTML.slice(0, 120))
  await undoRedo(false)
  t.check('one Ctrl+Z takes all seven back, the new code included', everything() === before)
  const reconciled = (origin) => events().filter((e) => e.scope === 'reconcile' && e.origin === origin).length
  t.check('the history keeps what was done, and says it was undone', reconciled('edit') === 7 && reconciled('undo') === 7, events().map((e) => e.origin + ':' + e.action).join())
  await undoRedo(true)
  t.check('Redo writes them again', everything() === after)

  key(document.body, 's', { code: 'KeyS', ctrlKey: true })
  t.check('the project is saved', !!(await t.until(() => !project.getState().isDirty, 30000)))
}
