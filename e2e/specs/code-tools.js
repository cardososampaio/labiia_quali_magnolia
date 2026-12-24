// The tools of a code, as a person uses them: its memo (written and read back
// in its own window), dividing it into subcodes from the keyboard, coding the
// repeats of its words, and relating it to another code, seen in the dialog
// and on a map. Each change is one Undo.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const memos = (await t.module('stores/memo-store')).useMemoStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const { t: tr } = await t.module('i18n/index')

  // Stands in for a person answering "yes" in the native question box.
  const asked = []
  window.api.askConfirm = async (message) => { asked.push(message); return true }

  const shot = async (name) => { if (!window.__shots) return; await t.sleep(700); t.log('SHOT ' + name); await t.sleep(2500) }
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
  const undoRedo = async (redo) => {
    key(document.body, 'z', { code: 'KeyZ', ctrlKey: true, shiftKey: !!redo })
    await t.sleep(700)
  }
  const rightClick = (el) => {
    const r = el.getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 40, clientY: r.top + 8 }))
  }
  const codeByName = (name) => codes.getState().flatCodes().find((c) => c.name === name)
  const codeRow = (name) => shown('[role="treeitem"][aria-level]').find((e) => text(e).startsWith(name))
  const menuItem = (label) => shown('.context-menu .context-menu-item').find((e) => text(e) === label)
  const codeMenu = async (codeName, label) => {
    const row = await t.until(() => codeRow(codeName), 5000)
    rightClick(row)
    const item = await t.until(() => menuItem(label), 3000)
    if (!item) throw new Error(`no "${label}" in the menu of ${codeName}: ${shown('.context-menu-item').map(text).join(' | ')}`)
    t.press(item)
  }
  const codingsOf = (codeGuid) => docs.getState().sources.reduce((n, s) => n + s.selections.reduce((m, sel) => m + sel.codings.filter((c) => c.codeGuid === codeGuid).length, 0), 0)
  const allCodings = () => docs.getState().sources.reduce((n, s) => n + s.selections.reduce((m, sel) => m + sel.codings.length, 0), 0)

  await t.call('automation_set_size', { width: 1366, height: 768 })
  const extra = 'Interviewer: What do people say?\nFirst one: the rent is the hardest part, and the rent is the hardest part again.\n' +
    'Second one: cheaper housing near campus would help, and the debt worries me every day.'
  docs.getState().addSource('Interview - Eli.txt', extra, 'text')
  await t.sleep(800)

  // ── Memo of a code ──────────────────────────────────────────────────
  let opened
  const openWindow = window.api.openMemoEditWindow
  window.api.openMemoEditWindow = (data) => { opened = data; return openWindow(data) }
  await codeMenu('Wellbeing', tr('labiia.codeTools.newMemo'))
  t.check('the menu opens a window for a new memo of the code', !!opened && opened.isNew === true && opened.memo.type === 'code', JSON.stringify(opened?.memo))

  let n = 0
  const inMemo = async (guid, body) => {
    const k = 'e2e-memo:' + n++
    localStorage.removeItem(k)
    const label = 'memo-' + guid.replace(/[^A-Za-z0-9-]/g, '_')
    try {
      await t.call('automation_eval', { label, script: `(async () => { let r; try { r = await (async () => { ${body} })() } catch (e) { r = 'ERR ' + e } localStorage.setItem('${k}', JSON.stringify(r ?? null)) })()` })
    } catch (e) {
      return { gone: String(e) }
    }
    const raw = await t.until(() => localStorage.getItem(k), 8000, 100)
    return raw ? JSON.parse(raw) : { noAnswer: true }
  }
  const memoGuid = opened?.memo.guid
  const ready = await t.until(async () => (await inMemo(memoGuid, `return !!document.querySelector('.ProseMirror')`)) === true, 30000, 500)
  t.check('the memo window shows an editor', !!ready)
  const written = await inMemo(memoGuid, `
    const ed = document.querySelector('.ProseMirror'); ed.focus(); document.execCommand('insertText', false, 'Feelings, sleep and loneliness go here.');
    await new Promise((r) => setTimeout(r, 300))
    return { title: document.querySelector('input')?.value, body: ed.textContent, active: document.activeElement === ed, text: document.body.textContent.replace(/\\s+/g, ' ').slice(0, 300) }`)
  t.log('memo window: ' + JSON.stringify(written))
  t.check('the new memo takes the name of the code as title', written?.title === 'Wellbeing', written?.title)
  await shot('memo-window|memo-edit')
  await inMemo(memoGuid, `const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(tr('memoEdit.saveAndClose'))}); b.click(); return true`)
  const saved = await t.until(() => memos.getState().memos.find((m) => m.guid === memoGuid), 8000)
  const wellbeing = codeByName('Wellbeing')
  t.check('saved, it is a memo of that code', saved?.codeGuid === wellbeing.guid && /loneliness/.test(saved?.content ?? ''), JSON.stringify(saved))
  t.check('the code gets its memo mark', !!(await t.until(() => codeRow('Wellbeing')?.querySelector(`[aria-label="${tr('labiia.codeMemo.mark')}"]`), 3000)))
  await shot('codes-panel-memo-mark')

  opened = null
  await codeMenu('Wellbeing', tr('labiia.codeTools.openMemo'))
  t.check('asking again opens the same memo, not a new one', opened?.memo.guid === memoGuid && !opened?.isNew, JSON.stringify(opened?.memo?.guid))
  const again = await t.until(async () => { const r = await inMemo(memoGuid, `return document.querySelector('.ProseMirror')?.textContent`); return typeof r === 'string' && r ? r : null }, 30000, 500)
  t.check('with what was written', /loneliness/.test(again ?? ''), String(again))
  await inMemo(memoGuid, `[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(tr('common.cancel'))})?.click(); return true`)
  await t.until(async () => (await inMemo(memoGuid, `return 1`))?.gone !== undefined, 8000, 300)

  // ── Dividing a code by the keys 1 to 9 ──────────────────────────────
  const before = { codes: codes.getState().flatCodes().length, codings: allCodings(), wellbeing: codingsOf(wellbeing.guid) }
  t.log('Wellbeing passages: ' + before.wellbeing)
  t.check('there are at least nine passages to divide', before.wellbeing >= 9, String(before.wellbeing))
  await codeMenu('Wellbeing', tr('labiia.codeTools.split'))
  const split = await t.until(() => dialog()?.querySelector('[role="grid"]') && dialog(), 5000)
  t.check('the split opens with the keyboard on the first name', document.activeElement?.getAttribute('aria-label') === tr('labiia.splitCode.columnName', { n: 1 }), document.activeElement?.outerHTML.slice(0, 120))
  await shot('split-empty')
  // One click at a time, as a person makes them.
  for (let i = 0; i < 7; i++) { t.press(button(tr('labiia.splitCode.add'), split)); await t.sleep(100) }
  const names = ['Exhaustion', 'Loneliness', 'Money worry', 'Sleep', 'Mood', 'Belonging need', 'Tutor', 'Study load', 'Other']
  names.forEach((name, i) => set(split.querySelector(`input[type="text"][aria-label="${tr('labiia.splitCode.columnName', { n: i + 1 })}"]`), name))
  await t.sleep(300)
  const grid = split.querySelector('[role="grid"]')
  grid.focus()
  for (let k = 1; k <= 9; k++) { key(grid, String(k)); await t.sleep(80) }
  const ticked = () => all('[role="row"] input[type="checkbox"]:checked', grid).length
  t.check('1 to 9 tick a box and go on to the next passage', ticked() === Math.min(9, ticked()) && ticked() >= 6, `${ticked()} boxes drawn as ticked`)
  const progress = () => text(split.querySelector('.labiia-tool-status'))
  t.check('the count follows', progress() === tr('labiia.splitCode.progress', { done: 9, count: before.wellbeing }), progress())
  key(grid, 'ArrowUp')
  await t.sleep(100)
  key(grid, '0')
  await t.sleep(200)
  t.check('0 clears the current passage', progress() === tr('labiia.splitCode.progress', { done: 8, count: before.wellbeing }), progress())
  key(grid, ' ')
  await t.sleep(200)
  t.check('Space ticks the box in focus again', progress() === tr('labiia.splitCode.progress', { done: 9, count: before.wellbeing }), progress())
  t.check('the list has the focus and names its current row', document.activeElement === grid && !!grid.getAttribute('aria-activedescendant'))
  await shot('split-nine')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('split-nine-dark')
  document.documentElement.setAttribute('data-theme', 'windows')

  key(grid, 'Escape')
  await t.sleep(300)
  t.check('Escape with work done asks before throwing it away', asked.includes(tr('labiia.splitCode.discard')), asked.join(' | '))
  t.check('and, told to discard, closes without changing the project', !dialog() && codes.getState().flatCodes().length === before.codes && allCodings() === before.codings)

  await codeMenu('Wellbeing', tr('labiia.codeTools.split'))
  const split2 = await t.until(() => dialog()?.querySelector('[role="grid"]') && dialog(), 5000)
  t.press(button(tr('labiia.splitCode.add'), split2))
  await t.sleep(300)
  ;['Alone', 'Mood', 'Care'].forEach((name, i) => set(split2.querySelector(`input[type="text"][aria-label="${tr('labiia.splitCode.columnName', { n: i + 1 })}"]`), name))
  await t.sleep(200)
  const grid2 = split2.querySelector('[role="grid"]')
  grid2.focus()
  for (const k of ['1', '2', '3', '1', '2']) { key(grid2, k); await t.sleep(80) }
  const apply = () => button(tr('labiia.splitCode.apply'), split2)
  t.press(apply())
  t.check('the split is done and the dialog closes', !!(await t.until(() => !dialog() && codeByName('Alone'), 15000)))
  const kids = () => codeByName('Wellbeing').children.map((c) => c.name)
  t.check('the subcodes and the one for the rest are under the code', ['Alone', 'Mood', 'Care', tr('labiia.splitCode.generalName')].every((x) => kids().includes(x)), kids().join())
  t.check('every passage left the code for a subcode', codingsOf(codeByName('Wellbeing').guid) === 0, String(codingsOf(codeByName('Wellbeing').guid)))
  t.check('no coding was lost or doubled', allCodings() === before.codings, `${allCodings()} of ${before.codings}`)
  await shot('after-split')
  await undoRedo(false)
  t.check('one Ctrl+Z takes the whole split back', codes.getState().flatCodes().length === before.codes && codingsOf(codeByName('Wellbeing').guid) === before.wellbeing && allCodings() === before.codings,
    `${codes.getState().flatCodes().length} codes, ${codingsOf(codeByName('Wellbeing').guid)} on the code`)
  t.check('the memo of the code is still its own', !!codeRow('Wellbeing')?.querySelector(`[aria-label="${tr('labiia.codeMemo.mark')}"]`))
  await undoRedo(true)
  t.check('Redo divides it again', codeByName('Wellbeing').children.length === 4)
  await undoRedo(false)

  // ── Repeating a coding ──────────────────────────────────────────────
  const rent = codeByName('Rent') ?? (() => { throw new Error('no Rent code') })()
  if (!codeRow('Rent')) { const parent = codeRow('Money'); parent.focus(); key(parent, 'ArrowRight'); await t.sleep(300) }
  const rentBefore = codingsOf(rent.guid)
  await codeMenu('Rent', tr('labiia.codeTools.repeat'))
  const rep = await t.until(() => dialog()?.querySelector('[role="grid"]') && dialog(), 5000)
  const found = await t.until(() => rep.querySelectorAll('.labiia-repeat-found').length > 0, 15000)
  t.check('it finds places by itself', !!found, text(rep.querySelector('[role="status"]')))
  const list = rep.querySelector('[role="grid"]')
  t.check('the keyboard is on the list of places', document.activeElement === list, document.activeElement?.outerHTML.slice(0, 80))
  await shot('repeat-found')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('repeat-found-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  const rowsNow = () => all('.labiia-tool-row', list)
  const repeatRows = () => rowsNow().filter((r) => r.querySelector('input[type="checkbox"]'))
  t.log('places: ' + repeatRows().map(text).join(' // '))
  // Move to the first two places (rows under a group heading) and tick them.
  let ticks = 0
  for (let i = 0; i < 8 && ticks < 2; i++) {
    key(list, 'ArrowDown')
    await t.sleep(80)
    const current = list.querySelector('.labiia-tool-row.current')
    if (current?.querySelector('input[type="checkbox"]')) { key(list, ' '); ticks++; await t.sleep(80) }
  }
  const applyRepeat = () => button(tr('labiia.repeatCoding.apply', { count: 2 }), rep)
  t.check('two places ticked from the keyboard', !!applyRepeat() && !applyRepeat().disabled, shown('button', rep).map(text).join(' | '))
  const see = button(tr('labiia.repeatCoding.open'), rep)
  t.press(see)
  const peek = await t.until(() => shown('.labiia-repeat-peek')[0], 5000)
  t.check('"See in document" opens the document and leaves a way back', !!peek && !!docs.getState().viewedDocumentGuid)
  await shot('repeat-peek')
  t.press(button(tr('labiia.repeatCoding.back'), peek))
  await t.sleep(400)
  t.check('back on the list with the ticks kept', !!applyRepeat() && !applyRepeat().disabled)
  t.press(applyRepeat())
  t.check('it says what was coded', !!(await t.until(() => text(rep).includes(tr('labiia.repeatCoding.coded', { count: 2 })), 5000)), text(rep.querySelector('.modal-actions')))
  t.check('the two places have the code', codingsOf(rent.guid) === rentBefore + 2, `${codingsOf(rent.guid)} after ${rentBefore}`)
  await shot('repeat-coded')
  key(list, 'Escape')
  await t.sleep(300)
  t.check('Escape closes it, with nothing left ticked', !dialog())
  await undoRedo(false)
  t.check('one Ctrl+Z takes both back', codingsOf(rent.guid) === rentBefore, String(codingsOf(rent.guid)))
  await undoRedo(true)
  t.check('Redo codes them again', codingsOf(rent.guid) === rentBefore + 2)

  // ── A relation, made in the dialog and changed on the map ───────────
  await codeMenu('Debt', tr('labiia.codeTools.relations'))
  const rel = await t.until(() => dialog(), 5000)
  t.check('a code without relations says so', text(rel).includes(tr('labiia.links.none')), text(rel))
  t.check('the dialog takes the keyboard', rel.contains(document.activeElement) || rel === document.activeElement, document.activeElement?.outerHTML.slice(0, 80))
  t.press(button(tr('labiia.links.addRelation'), rel))
  const combo = await t.until(() => rel.querySelector('[role="combobox"]'), 3000)
  combo.focus()
  set(combo, 'Rent')
  await t.sleep(200)
  key(combo, 'Enter')
  await t.sleep(200)
  const typeSelect = rel.querySelector('select')
  const causes = [...typeSelect.options].find((o) => o.textContent === tr('labiia.links.types.causes'))
  set(typeSelect, causes.value)
  await t.sleep(200)
  await shot('relation-form')
  t.press(button(tr('common.add'), rel))
  t.check('the relation is recorded', !!(await t.until(() => state.getState().data.links.length === 1, 3000)), JSON.stringify(state.getState().data.links))
  t.check('and read as a sentence', text(rel).includes(`Debt ${tr('labiia.links.types.causes')} Rent`), text(rel))
  await shot('relation-listed')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('relation-listed-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  t.press(button(tr('labiia.links.allButton'), rel))
  const allLinks = await t.until(() => dialog()?.querySelector('[role="grid"]') && dialog(), 5000)
  t.check('all the relations of the project are listed as a table', !!allLinks && text(allLinks).includes('Debt') && text(allLinks).includes('Rent'))
  await shot('relations-all')
  t.press(button(tr('labiia.links.back'), allLinks))
  await t.sleep(300)
  const relAgain = dialog()
  key(relAgain, 'Escape')
  await t.sleep(300)
  t.check('Escape closes the relations', !dialog())

  const tabNames = shown('.ribbon-tab')
  t.press(tabNames.find((e) => text(e) === tr('labiia.ribbon.tabAnalyses')))
  const mapButton = await t.until(() => shown('.ribbon-btn[data-ribbon-id="relationship-map"]')[0], 3000)
  t.press(mapButton)
  const bring = await t.until(() => button(tr('labiia.links.bringButton')), 8000)
  t.check('the map offers to bring relations', !!bring)
  t.press(bring)
  const panel = await t.until(() => shown('.labiia-links-panel')[0], 3000)
  t.check('the panel of relations opens with the keyboard on it', panel?.contains(document.activeElement))
  await shot('map-bring')
  t.press(button(tr('labiia.links.insert'), panel))
  const label = () => shown('*').find((e) => e.children.length === 0 && e.textContent.trim() === tr('labiia.links.types.causes') && !e.closest('.labiia-links-panel'))
  t.check('the two codes and the relation are drawn', !!(await t.until(label, 5000)))
  t.check('and the panel says it is on the map', text(panel).includes(tr('labiia.links.onMap')), text(panel))
  key(panel.querySelector('input'), 'Escape')
  await t.sleep(300)
  t.check('Escape closes the panel', !shown('.labiia-links-panel').length)
  await shot('map-relation')
  const at = label().getBoundingClientRect()
  label().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: at.left + at.width / 2, clientY: at.top + at.height / 2 }))
  const menu = await t.until(() => shown('.labiia-links-menu')[0], 3000)
  t.check('the label opens the menu of the relation', !!menu && menu.contains(document.activeElement), document.activeElement?.outerHTML.slice(0, 80))
  await shot('map-label-menu')
  t.press(shown('.context-menu-item', menu).find((e) => text(e) === tr('labiia.links.types.contradicts')))
  t.check('choosing another type changes the relation', !!(await t.until(() => state.getState().data.links[0]?.typeGuid !== causes.value, 3000)), state.getState().data.links[0]?.typeGuid)
  await t.sleep(400)
  t.check('the map shows the new type', !label() && !!shown('*').find((e) => e.children.length === 0 && e.textContent.trim() === tr('labiia.links.types.contradicts')))
  await undoRedo(false)
  t.check('one Ctrl+Z brings the type back', state.getState().data.links[0]?.typeGuid === causes.value)
  await undoRedo(true)
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('map-relation-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  t.press(shown('.ribbon-tab').find((e) => text(e) === tr('toolbar.tabHome')))
  await codeMenu('Debt', tr('labiia.codeTools.relations'))
  const rel3 = await t.until(() => dialog(), 5000)
  t.check('the dialog shows what the map changed', text(rel3).includes(tr('labiia.links.types.contradicts')), text(rel3))
  key(rel3, 'Escape')
  await t.sleep(300)

  // ── The memo in the codebook ────────────────────────────────────────
  t.press(shown('.ribbon-btn[data-ribbon-id="codebook"]')[0])
  const inBook = async (body) => {
    const k = 'e2e-book:' + n++
    localStorage.removeItem(k)
    try { await t.call('automation_eval', { label: 'codebook', script: `localStorage.setItem('${k}', JSON.stringify((() => { ${body} })() ?? null))` }) } catch { return null }
    const got = await t.until(() => localStorage.getItem(k), 2000, 100)
    return got ? JSON.parse(got) : null
  }
  const listed = await t.until(async () => ((await inBook("return document.body.innerText.includes('Wellbeing')")) ? true : null), 20000, 500)
  t.check('the codebook opens', !!listed)
  await inBook("[...document.querySelectorAll('span')].find((e) => e.textContent === 'Wellbeing').click()")
  await t.sleep(600)
  const shownMemo = await inBook('return document.body.innerText')
  t.check('the codebook shows the memo of the code', !!shownMemo && shownMemo.includes('Feelings, sleep and loneliness go here.'), shownMemo)
  t.check('without saying beside it that the code has no memo', !!shownMemo && !shownMemo.split(tr('labiia.codeMemo.heading'))[0].includes(tr('codebook.noMemo')), shownMemo)
  await shot('codebook-memo|codebook')
  await t.call('automation_eval', { label: 'codebook', script: 'window.close()' }).catch(() => {})
}
