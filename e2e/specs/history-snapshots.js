// The history of a project and its restore points, as a person uses them:
// operations appear in one timeline that can be filtered, justified and
// exported, and Undo adds to it; a point keeps the project as it was, is made
// by itself before changing many things at once, and restoring it brings the
// content back while keeping what the history recorded since.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const tags = (await t.module('stores/tag-store')).useTagStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const prefs = (await t.module('stores/preferences-store')).usePreferencesStore
  const queries = (await t.module('stores/query-store')).useQueryStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const { recordEvent } = await t.module('labiia/state/edit')
  const { snapshotApi } = await t.module('labiia/snapshots/api')
  const { t: tr } = await t.module('i18n/index')

  // Stands in for a person answering the native boxes.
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
  const undo = async () => { key(document.body, 'z', { code: 'KeyZ', ctrlKey: true }); await t.sleep(900) }
  const events = () => state.getState().events
  const byName = (name) => docs.getState().sources.find((s) => s.name === name)
  const codeByName = (name) => codes.getState().flatCodes().find((c) => c.name === name)
  /** Everything a restore point must bring back. */
  const content = () => JSON.stringify([
    [...docs.getState().sources].sort((a, b) => a.name.localeCompare(b.name)).map((s) => [s.name, docs.getState().sourceContents[s.guid] ?? '',
      s.selections.map((x) => [x.startPosition, x.endPosition, x.surveyCell?.respondentId ?? '', x.codings.map((c) => c.codeGuid).sort().join()]).map(String).sort()]),
    codes.getState().flatCodes().map((c) => c.name).sort(),
    tags.getState().tags.map((x) => [x.name, x.memberSourceGuids.length, x.memberSurveyRespondents?.length ?? 0]).map(String).sort()
  ])
  const tree = (name) => shown('[data-document-guid][role="treeitem"]').find((e) => text(e).startsWith(name))
  const rightClick = (el, o = {}) => {
    const r = el.getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 40, clientY: r.top + 8, ...o }))
  }
  const menuItem = (label) => shown('.context-menu .context-menu-item').find((e) => text(e) === label)
  const removeDocuments = async (names) => {
    t.press(tree(names[0]))
    await t.sleep(200)
    for (const name of names.slice(1)) tree(name).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    await t.sleep(200)
    rightClick(tree(names[0]))
    const label = names.length > 1 ? tr('documents.removeCount', { count: names.length }) : tr('documents.removeDocument')
    const item = await t.until(() => menuItem(label), 3000)
    if (!item) throw new Error(`no "${label}": ${shown('.context-menu-item').map(text).join(' | ')}`)
    t.press(item)
    await t.until(() => names.every((n) => !byName(n)), 20000)
    await t.sleep(400)
  }
  const points = async () => (await snapshotApi.list(project.getState().filePath)).points
  const saved = () => t.until(() => !project.getState().isDirty, 30000)

  await t.call('automation_set_size', { width: 1366, height: 768 })
  await t.sleep(500)
  t.press(shown('.ribbon-tab').find((e) => text(e) === tr('labiia.ribbon.tabAnalyses')))
  const historyButton = await t.until(() => shown('.ribbon-btn[data-ribbon-id="code-history"]')[0], 3000)
  // ── Operations to record ────────────────────────────────────────────
  const ana = byName('Interview - Ana.txt')
  const trust = codes.getState().addCode('Trust', '#8E5BB5')
  const sel = docs.getState().addSelection(ana.guid, 0, 11, 'Interviewer', undefined, undefined)
  docs.getState().addCodingToSelection(ana.guid, sel, trust)
  const category = tags.getState().createCategory('Round', 'text')
  await t.sleep(300)
  await removeDocuments(['Interview - Dee.txt'])
  const me = prefs.getState().userName
  prefs.setState({ userName: 'Second Person' })
  recordEvent({ scope: 'case', action: 'create', target: { name: 'Case of another person' }, counts: { cases: 1 } }, { undoable: false })
  prefs.setState({ userName: me })
  await t.sleep(500)

  // ── The window ──────────────────────────────────────────────────────
  historyButton.focus()
  t.press(historyButton)
  let win = await t.until(() => dialog()?.querySelector('.labiia-history-filters') && dialog(), 8000)
  t.check('the history opens with the keyboard inside', !!win && win.contains(document.activeElement), document.activeElement?.outerHTML.slice(0, 100))
  const lines = () => shown('.labiia-timeline-row:not(.labiia-timeline-head)', dialog()).map(text)
  await t.sleep(500)
  t.log('timeline: ' + lines().join(' || '))
  t.check('the history of the codes outlives the saves made meanwhile', lines().some((l) => l.includes('Trust')), lines().join(' || '))
  t.check('the operations are listed, the newest first', lines()[0]?.includes('Case of another person') && lines().some((l) => l.includes('Trust')) && lines().some((l) => l.includes('Interview - Dee.txt')) && lines().some((l) => l.includes('Round')), lines().join(' || '))
  t.check('each day has a heading', shown('.labiia-timeline-day', win).length === 1)
  await both('history-timeline')

  const select = (label) => shown(`select[aria-label="${label}"]`, win)[0]
  const scope = select(tr('labiia.timeline.filterScope'))
  set(scope, 'document')
  await t.sleep(300)
  t.check('filtering by kind keeps only those', lines().length === 1 && lines()[0].includes('Interview - Dee.txt'), lines().join(' || '))
  set(scope, '')
  await t.sleep(200)
  set(select(tr('labiia.timeline.filterPerson')), '=Second Person')
  await t.sleep(300)
  t.check('filtering by person keeps only theirs', lines().length === 1 && lines()[0].includes('Case of another person'), lines().join(' || '))
  set(select(tr('labiia.timeline.filterPerson')), '')
  const search = win.querySelector('input[type="search"]')
  set(search, 'trust')
  await t.sleep(300)
  t.check('searching finds by the name of the code', lines().length >= 1 && lines().every((l) => l.includes('Trust')), lines().join(' || '))
  const [from] = shown('input[type="date"]', win)
  set(from, '2999-01-01')
  await t.sleep(300)
  t.check('a period with nothing says so', lines().length === 0 && text(win).includes(tr('labiia.codeHistory.noMatch')))
  t.press(button(tr('labiia.timeline.clear'), win))
  await t.sleep(300)
  t.check('clearing the filters shows all again', lines().length >= 4 && search.value === '')

  // A reason, written on the line of the deleted document.
  const removedLine = shown('.labiia-timeline-row', win).find((r) => text(r).includes('Interview - Dee.txt'))
  const why = removedLine.querySelector('textarea')
  why.focus()
  set(why, 'She asked to leave the study')
  await t.sleep(150)
  why.blur()
  why.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  await t.sleep(300)
  t.check('the justification is kept with the operation', events().some((e) => e.justification === 'She asked to leave the study' && e.scope === 'document'))
  await shot('history-justified')

  // Exporting what is listed, and the history of the codes.
  const exported = []
  const table = window.api.labiiaExportTable
  window.api.labiiaExportTable = async (request) => { const result = await table(request); exported.push({ request, result }); return result }
  const csv = window.api.exportCsv
  window.api.exportCsv = async (content, name) => { exported.push({ content, name }); return csv(content, name) }
  // Stands in for the system's "save as" window of the report.
  window.api.lexical = { ...window.api.lexical, saveFile: async (...file) => { exported.push({ file }); return true } }
  t.press(shown('button', win).find((b) => text(b).startsWith(tr('common.export'))))
  const choice = await t.until(() => shown('[role="menuitem"]').find((b) => text(b).includes('CSV')), 3000)
  key(document.activeElement, 'Escape')
  await t.sleep(300)
  t.check('Escape closes the export menu and not the window', !shown('[role="menuitem"]').some((b) => text(b).includes('CSV')) && dialog() === win, String(!!choice))
  t.press(shown('button', win).find((b) => text(b).startsWith(tr('common.export'))))
  t.press(await t.until(() => shown('[role="menuitem"]').find((b) => text(b).includes('CSV')), 3000))
  await t.until(() => exported.length === 1, 15000)
  const first = exported[0]
  t.check('the list is exported, with the reason', !!first?.result?.path && JSON.stringify(first.request).includes('She asked to leave the study'), JSON.stringify(first?.result))
  t.press(button(tr('labiia.codeHistory.exportCsv'), win))
  await t.until(() => exported.length === 2, 15000)
  t.check('the history of the codes is exported as CSV', exported[1]?.content?.includes('Trust'), String(exported[1]?.name))
  t.press(button(tr('labiia.codeHistory.exportReport'), win))
  await t.until(() => exported.length === 3, 15000)
  await t.sleep(1500)
  t.check('exports are recorded, without becoming something to undo', events().filter((e) => e.scope === 'export').length >= 2, events().map((e) => e.scope + ':' + e.action).join())

  key(document.activeElement, 'Escape')
  await t.sleep(400)
  t.check('Escape closes the history', !dialog())
  t.check('and the keyboard goes back to the button', document.activeElement === historyButton, document.activeElement?.outerHTML.slice(0, 100))

  // ── Undo keeps the history ──────────────────────────────────────────
  const before = events().length
  await undo()
  t.check('Undo brings the document back', !!byName('Interview - Dee.txt'))
  t.check('and adds to the history instead of erasing', events().length > before && events().some((e) => e.origin === 'undo' && e.scope === 'document') && events().some((e) => e.origin === 'edit' && e.scope === 'document' && e.justification === 'She asked to leave the study'),
    events().slice(before - 2).map((e) => e.origin + ':' + e.scope + ':' + e.action).join())
  key(document.body, 's', { code: 'KeyS', ctrlKey: true })
  await saved()

  // ── Restore points ──────────────────────────────────────────────────
  t.press(historyButton)
  win = await t.until(dialog, 5000)
  const tab = (name) => shown('[role="tab"]', win).find((b) => text(b) === name)
  tab(tr('labiia.timeline.tab')).focus()
  key(tab(tr('labiia.timeline.tab')), 'ArrowRight')
  const view = await t.until(() => shown('.labiia-snapshots', win)[0], 5000)
  t.check('arrows move to the restore points', !!view && document.activeElement === tab(tr('labiia.snapshots.title')))
  t.check('with none yet, it says so', !!(await t.until(() => text(view).includes(tr('labiia.snapshots.empty')), 5000)), text(view).slice(0, 300))
  t.check('the window says the copies hold the research material', text(view).includes(tr('labiia.snapshots.sensitive')))
  const name = view.querySelector(`input[aria-label="${tr('labiia.snapshots.labelField')}"]`)
  set(name, 'Before cleaning up')
  await t.sleep(100)
  const atPoint = content()
  const eventsAtPoint = events().length
  t.press(button(tr('labiia.snapshots.create'), view))
  const row = () => shown('tbody tr', view)
  t.check('the named point is listed', !!(await t.until(() => row().length === 1 && text(row()[0]).includes('Before cleaning up'), 20000)), row().map(text).join(' || '))
  t.check('as made by the person, beside the project', text(row()[0]).includes(tr('labiia.snapshots.manual')) && !(await points())[0].inDataFolder, row().map(text).join(' || '))
  t.check('making it leaves nothing to save', !!(await saved()))
  await both('snapshots-one')
  key(document.activeElement, 'Escape')
  await t.sleep(400)
  t.check('Escape closes it', !dialog())

  // ── Made by itself before changing many things ──────────────────────
  const automatic = async () => (await points()).filter((p) => p.automatic)
  const forget = async () => {
    const ids = (await automatic()).map((p) => p.id)
    if (ids.length) await snapshotApi.delete(project.getState().filePath, ids)
  }
  await removeDocuments(['Interview - Chen.txt', 'Interview - Dee.txt'])
  t.check('one point before removing several documents', (await automatic()).some((p) => p.label === tr('labiia.snapshots.reason.deleteDocuments')), JSON.stringify(await points()))
  await forget()

  queries.getState().setComplexQuery({ documentFilter: {}, codeCondition: { type: 'text', searchText: 'rent', caseSensitive: false, wholeWord: true } })
  await t.until(() => { const s = queries.getState(); return s.isActive && !s.isLoading }, 20000)
  const all_ = codes.getState().addCode('Coded all', '#888888')
  window.api.sendQueryResultsAction('code-all-existing-code', { guid: all_ })
  await t.until(() => docs.getState().sources.some((s) => s.selections.some((x) => x.codings.some((c) => c.codeGuid === all_))), 30000)
  t.check('one point before coding all the results', (await automatic()).some((p) => p.label === tr('labiia.snapshots.reason.codeAll')), JSON.stringify(await automatic()))
  queries.getState().clearQuery()
  await forget()

  const wellbeing = codeByName('Wellbeing')
  const codeRow = () => shown('[role="treeitem"][aria-level]').find((e) => text(e).startsWith('Wellbeing'))
  rightClick(codeRow())
  t.press(await t.until(() => menuItem(tr('labiia.codeTools.split')), 3000))
  const split = await t.until(() => dialog()?.querySelector('[role="grid"]') && dialog(), 8000)
  set(split.querySelector(`input[type="text"][aria-label="${tr('labiia.splitCode.columnName', { n: 1 })}"]`), 'Tired')
  await t.sleep(200)
  const grid = split.querySelector('[role="grid"]')
  grid.focus()
  key(grid, '1')
  await t.sleep(200)
  t.press(button(tr('labiia.splitCode.apply'), split))
  await t.until(() => !dialog() && codeByName('Tired'), 20000)
  t.check('one point before dividing a code', !!codeByName('Tired') && (await automatic()).some((p) => p.label === tr('labiia.snapshots.reason.split')), JSON.stringify(await automatic()))
  t.check('the code it divided is still there', !!codes.getState().findCode(wellbeing.guid))
  await saved()

  // ── Restoring ───────────────────────────────────────────────────────
  const changedContent = content()
  t.check('the project changed since the point', changedContent !== atPoint)
  const eventsBefore = events().map((e) => e.id)
  t.press(historyButton)
  win = await t.until(dialog, 5000)
  t.press(tab(tr('labiia.snapshots.title')))
  await t.until(() => shown('tbody tr', dialog()).length >= 2, 8000)
  await both('snapshots-list')
  const rowsNow = () => shown('tbody tr', dialog())
  const named = () => rowsNow().find((r) => text(r).includes('Before cleaning up'))
  answer = false
  asked.length = 0
  t.press(button(tr('labiia.snapshots.restore'), named()))
  await t.sleep(600)
  t.check('restoring asks first, and "no" changes nothing', asked.length === 1 && content() === changedContent && !!dialog(), asked.join(' | '))
  answer = true
  t.press(button(tr('labiia.snapshots.restore'), named()))
  t.check('the window closes when it is restored', !!(await t.until(() => !dialog() && asked.length >= 3, 60000)), asked.join(' | '))
  await t.sleep(1500)
  t.check('the content is exactly what it was at the point', content() === atPoint, content() === atPoint ? '' : `${content().slice(0, 400)} != ${atPoint.slice(0, 400)}`)
  const kept = new Set(events().map((e) => e.id))
  t.check('the history recorded since is still there', eventsBefore.every((id) => kept.has(id)) && events().length > eventsAtPoint, `${events().length} events, ${eventsBefore.filter((id) => !kept.has(id)).length} lost`)
  t.check('the restoration is in it', events().some((e) => e.scope === 'snapshot' && e.action === 'restored' && e.target?.name === 'Before cleaning up'), events().map((e) => e.scope + ':' + e.action).join())
  const now = await points()
  t.check('the project as it was before is kept as a point', now.some((p) => p.label === tr('labiia.snapshots.labelBefore')), now.map((p) => p.label).join(' | '))
  t.check('nothing is left to save', !!(await saved()))

  // ── Deleting points ─────────────────────────────────────────────────
  t.press(shown('.ribbon-tab').find((e) => text(e) === tr('labiia.ribbon.tabAnalyses')))
  const again = await t.until(() => shown('.ribbon-btn[data-ribbon-id="code-history"]')[0], 3000)
  t.press(again)
  win = await t.until(dialog, 5000)
  t.press(tab(tr('labiia.snapshots.title')))
  await t.until(() => shown('tbody tr', dialog()).length === now.length, 8000)
  const everyBox = dialog().querySelector(`input[aria-label="${tr('labiia.snapshots.selectAll')}"]`)
  t.press(everyBox)
  await t.sleep(200)
  const remove = button(tr('labiia.snapshots.deleteSelected', { n: now.length }), dialog())
  t.check('all the points can be ticked at once', !!remove && !remove.disabled, shown('button', dialog()).map(text).join(' | '))
  t.press(remove)
  t.check('deleting them empties the list', !!(await t.until(async () => (await points()).length === 0, 20000)) && asked.at(-1) === tr('labiia.snapshots.deleteConfirm', { count: now.length }), asked.at(-1))

  // ── A project in use by someone else ────────────────────────────────
  const view2 = () => shown('.labiia-snapshots', dialog())[0]
  set(view2().querySelector(`input[aria-label="${tr('labiia.snapshots.labelField')}"]`), 'Kept')
  await t.sleep(100)
  t.press(button(tr('labiia.snapshots.create'), view2()))
  await t.until(() => shown('tbody tr', dialog()).length === 1, 20000)
  await saved()
  const marker = project.getState().checkoutMarker
  project.setState({ checkoutMarker: { ...marker, userName: 'Somebody Else' } })
  await t.sleep(400)
  t.check('read only: restoring is off, and it says why', shown('tbody button', dialog()).every((b) => b.disabled) && text(view2()).includes(tr('labiia.snapshots.readOnlyLocked')), text(view2()).slice(0, 400))
  await shot('snapshots-read-only')
  t.press(tab(tr('labiia.timeline.tab')))
  await t.until(() => shown('.labiia-history-why', dialog()).length, 8000)
  t.check('read only: justifications cannot be written, nor recording paused', shown('.labiia-history-why', dialog()).every((a) => a.readOnly) && dialog().querySelector('.labiia-history-switch input').disabled)
  project.setState({ checkoutMarker: marker })

  // ── A project never saved ───────────────────────────────────────────
  t.press(tab(tr('labiia.snapshots.title')))
  await t.until(view2, 5000)
  const path = project.getState().filePath
  project.setState({ filePath: null })
  await t.sleep(400)
  t.check('never saved: it asks to save first', text(view2()) === tr('labiia.snapshots.neverSaved'), text(view2()).slice(0, 200))
  project.setState({ filePath: path })
  await t.sleep(300)
  key(dialog().querySelector('[role="tab"][aria-selected="true"]'), 'Escape')
  await t.sleep(300)
  t.check('the window closes', !dialog())
  await saved()
}
