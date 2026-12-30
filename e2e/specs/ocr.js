// Recognize text: the warning beside a scanned PDF, the consent before the
// first download, reading pages (one and two columns), a drawn area and a
// picture, the check side by side, and the new document, which one Undo takes
// back, leaving the original as it was. Needs E2E_OCR_DATA (see
// ocr.prepare.mjs); nothing is downloaded. It ends with a recognition under
// way, for the app to be closed in the middle of it.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const undo = (await t.module('stores/undo-store')).useUndoStore
  const { ocrApi } = await t.module('labiia/ocr/api')
  const { t: tr } = await t.module('i18n/index')

  const shot = async (name, wait = 700) => { if (!window.__shots) return; await t.sleep(wait); t.log('SHOT ' + name); await t.sleep(1500) }
  const shown = (sel, root = document) => [...root.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label, root = document) => shown('button', root).find((b) => text(b) === label)
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
  const asked = []
  window.api.askConfirm = async (m) => { asked.push(m); return true }

  await t.call('automation_set_size', { width: 1366, height: 768 })
  const status = await ocrApi.status()
  const installed = (code) => status.find((s) => s.code === code)?.installed
  if (!installed('por')) { t.log('SKIP no language data: set E2E_OCR_DATA'); return }
  t.check('a language file with one byte changed does not count', installed('eng') === false, JSON.stringify(status))

  const path = (name) => ('__E2E_ROOT__/e2e/fixture/' + name).replace(/^\/(?=[A-Za-z]:)/, '')
  const add = async (name, type) => {
    await t.call('automation_grant', { path: path(name) })
    const [f] = await window.api.readTextFiles([path(name)])
    if (f.error) throw new Error(f.error)
    return docs.getState().addSource(f.name, f.content, type, f.formatting)
  }
  const scanned = await add('scanned.pdf', 'pdf')
  const picture = await add('scanned-page.jpg', 'image')
  // Only scanned pages: scanned.pdf has a typed page too, which is text enough.
  const imagesOnly = await add('scanned-only.pdf', 'pdf')
  const source = (guid) => docs.getState().sources.find((s) => s.guid === guid)
  const original = JSON.stringify([source(scanned), docs.getState().sourceContents[scanned]])

  // ── The warning beside a PDF with next to no text ───────────────────
  await t.until(() => shown('.ocr-badge').length, 5000)
  t.check('the list warns beside the scanned PDF, and only there', shown('.ocr-badge').length === 1, String(shown('.ocr-badge').length))
  await shot('ocr-list-warning')
  t.check('and it is the PDF with images only', !!shown('.ocr-badge')[0]?.closest('[role="treeitem"], li, div')?.textContent.includes('scanned-only'))
  // The window that says what was imported covers the list until it closes.
  await t.until(() => !shown('.import-progress').length, 15000)
  t.press(shown('.ocr-badge')[0])
  const dialog = () => shown('.labiia-ocr')[0]
  t.check('the warning opens "Recognize text"', !!(await t.until(dialog, 5000)))
  t.check('with the keyboard in the window', dialog().contains(document.activeElement))

  const check = (name) => {
    const label = shown('label.ocr-check', dialog()).find((l) => text(l) === name)
    return label?.querySelector('input')
  }
  const names = { por: tr('labiia.lexical.portuguese'), eng: tr('labiia.lexical.english'), spa: tr('labiia.lexical.spanish') }
  const only = async (codes) => {
    await t.until(() => dialog() && check(names.por), 8000)
    for (const code of ['por', 'eng', 'spa']) if (check(names[code]).checked && !codes.includes(code)) { check(names[code]).click(); await t.sleep(100) }
    for (const code of codes) if (!check(names[code]).checked) { check(names[code]).click(); await t.sleep(100) }
  }

  // ── Consent before a download ───────────────────────────────────────
  await only(['eng', 'spa'])
  // What is already here takes a moment to be checked.
  await t.until(() => shown('.ocr-consent', dialog()).length, 10000)
  const consent = shown('.ocr-consent', dialog()).map(text).join(' ')
  t.check('before a download it says what, how big and from where', consent.includes('raw.githubusercontent.com') && consent.includes('MB') && consent.includes(names.eng) && consent.includes(names.spa), consent)
  t.check('and the button says so', !!button(tr('labiia.ocr.downloadAndRead'), dialog()))
  t.check('two languages at most', check(names.por).disabled)
  await shot('ocr-consent')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('ocr-consent-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  await only(['por'])
  t.check('with the data here, nothing is asked', !shown('.ocr-consent', dialog()).length && !!button(tr('labiia.ocr.read'), dialog()))
  await t.until(() => text(dialog()).includes(tr('labiia.ocr.textlessPages', { count: 2 })), 8000)
  t.check('it counts the pages without text', text(dialog()).includes(tr('labiia.ocr.textlessPages', { count: 2 })), text(dialog()))
  t.check('the window fits a 1366×768 screen', dialog().getBoundingClientRect().bottom <= innerHeight && dialog().getBoundingClientRect().top >= 0)

  // ── Cancel in the middle, then read the pages without text ──────────
  const radio = (label) => shown('label.ocr-check', dialog()).find((l) => text(l) === label)?.querySelector('input')
  t.press(button(tr('labiia.ocr.read'), dialog()))
  t.check('it shows progress', !!(await t.until(() => dialog()?.querySelector('progress'), 10000)))
  key(dialog(), 'Escape')
  t.check('Escape stops the reading', !!(await t.until(() => !dialog()?.querySelector('progress') || dialog().querySelector('.ocr-columns'), 30000)))
  if (dialog()?.querySelector('.ocr-columns')) t.press(button(tr('labiia.ocr.discard'), dialog()))
  else key(dialog(), 'Escape')
  t.check('nothing was created', !!(await t.until(() => !dialog(), 5000)) && docs.getState().sources.filter((s) => s.name.includes('scanned')).length === 3)

  docs.getState().viewDocument(scanned)
  const toolbar = await t.until(() => button(tr('labiia.ocr.menu')), 10000)
  t.check('the bar above a PDF offers it', !!toolbar)
  t.press(toolbar)
  await t.until(dialog, 5000)
  await only(['por'])
  await t.until(() => radio(tr('labiia.ocr.textlessPages', { count: 2 }))?.disabled === false, 8000)
  radio(tr('labiia.ocr.textlessPages', { count: 2 })).click()
  await t.sleep(200)
  const started = performance.now()
  t.press(button(tr('labiia.ocr.read'), dialog()))
  await t.until(() => dialog()?.querySelector('progress'), 10000)
  await shot('ocr-reading', 100)
  const review = () => dialog()?.querySelector('.ocr-columns')
  t.check('the pages are read', !!(await t.until(review, 120000)), text(dialog()))
  t.log(`two pages in ${Math.round(performance.now() - started)} ms`)
  const area = () => dialog().querySelector('.ocr-editor textarea')
  const first = area().value
  t.check('one column: the text is there', first.includes('Durante três semanas') && first.includes('enfermeira'), first.slice(0, 300))
  t.check('a sentence is not cut into two paragraphs', /somente depois do último atendimento/.test(first), first.slice(0, 400))
  await t.until(() => dialog().querySelector('.ocr-picture img'), 10000)
  t.check('the image is beside the text', !!dialog().querySelector('.ocr-picture img'))
  await shot('ocr-review')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('ocr-review-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  t.press(button(tr('labiia.ocr.nextPage'), dialog()))
  await t.until(() => area().value !== first, 5000)
  const second = area().value
  const at = (s) => second.indexOf(s)
  t.check('two columns: the left one first, then the right one', at('Durante três semanas') >= 0 && at('Por fim, cabe registrar') > at('Durante três semanas'), `${at('Durante três semanas')} ${at('Por fim')} ${second.slice(0, 200)}`)
  await shot('ocr-review-two-columns')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area(), second + '\nCorrigido à mão.')
  area().dispatchEvent(new Event('input', { bubbles: true }))
  const checkedBox = shown('label.ocr-check', dialog()).find((l) => text(l) === tr('labiia.ocr.markChecked'))
  checkedBox.querySelector('input').click()
  await t.sleep(300)
  t.check('the count of checked pages follows', text(dialog()).includes(tr('labiia.ocr.checkedCount', { checked: 1, total: 2 })), text(dialog().querySelector('.ocr-pagebar')))
  const before = docs.getState().sources.length
  undo.getState().clearHistory()
  t.press(button(tr('labiia.ocr.create'), dialog()))
  await t.until(() => !dialog(), 5000)
  const made = docs.getState().sources.find((s) => s.name === tr('labiia.ocr.documentName', { name: 'scanned.pdf' }))
  const body = made && docs.getState().sourceContents[made.guid]
  t.check('a new text document with the pages, saying which were not checked', !!body && body.includes('Corrigido à mão.') && body.includes(tr('labiia.ocr.marker.unchecked')) && body.split(tr('labiia.ocr.marker.unchecked')).length === 2, body?.slice(0, 200))
  t.check('the original is as it was', JSON.stringify([source(scanned), docs.getState().sourceContents[scanned]]) === original)
  key(document.body, 'z', { code: 'KeyZ', ctrlKey: true })
  await t.sleep(1000)
  t.check('one Ctrl+Z takes the new document back', docs.getState().sources.length === before && !source(made.guid), `${docs.getState().sources.length} ${before}`)
  key(document.body, 'z', { code: 'KeyZ', ctrlKey: true, shiftKey: true })
  await t.sleep(1000)
  t.check('and Redo brings it again', !!source(made.guid))

  // ── An area drawn on the page ───────────────────────────────────────
  docs.getState().viewDocument(scanned)
  t.press(await t.until(() => button(tr('labiia.ocr.menu')), 10000))
  await t.until(dialog, 5000)
  await only(['por'])
  radio(tr('labiia.ocr.area')).click()
  const pick = await t.until(() => dialog().querySelector('.ocr-picker-page'), 10000)
  t.check('the page is shown to draw on', !!pick)
  pick.focus()
  key(pick, 'Enter', { code: 'Enter' })
  await t.sleep(300)
  t.check('Enter draws an area from the keyboard', !!dialog().querySelector('.ocr-area'))
  // Then with the mouse, over the top part of the page: the title and the first lines.
  const r = pick.getBoundingClientRect()
  const point = (type, x, y) => pick.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: r.left + x, clientY: r.top + y }))
  pick.setPointerCapture = () => {}
  point('pointerdown', 2, 2)
  await t.sleep(100)
  point('pointermove', r.width - 4, r.height * 0.3)
  await t.sleep(100)
  point('pointerup', r.width - 4, r.height * 0.3)
  await t.sleep(300)
  await shot('ocr-area')
  t.press(button(tr('labiia.ocr.read'), dialog()))
  await t.until(review, 120000)
  const part = area()?.value ?? ''
  t.check('only the area is read', part.includes('Relatório') && part.length < first.length * 0.7, `${part.length}/${first.length} ${part.slice(0, 200)}`)
  asked.length = 0
  key(dialog(), 'Escape')
  t.check('leaving the check asks first', !!(await t.until(() => !dialog(), 5000)) && asked.length === 1)

  // ── A picture ───────────────────────────────────────────────────────
  docs.getState().viewDocument(picture)
  await t.sleep(1200)
  t.press(await t.until(() => button(tr('labiia.ocr.menu')), 10000))
  await t.until(dialog, 5000)
  await only(['por'])
  t.press(button(tr('labiia.ocr.read'), dialog()))
  await t.until(review, 120000)
  t.check('a picture is read', (area()?.value ?? '').includes('Durante três semanas'), (area()?.value ?? '').slice(0, 200))
  await shot('ocr-review-picture')
  key(dialog(), 'Escape')
  await t.until(() => !dialog(), 5000)

  // ── Closing the program in the middle of a reading ──────────────────
  docs.getState().viewDocument(scanned)
  await t.sleep(1200)
  t.press(await t.until(() => button(tr('labiia.ocr.menu')), 10000))
  await t.until(dialog, 5000)
  await only(['por'])
  // The button waits for the file to open.
  await t.until(() => button(tr('labiia.ocr.read'), dialog())?.disabled === false, 10000)
  t.press(button(tr('labiia.ocr.read'), dialog()))
  await t.until(() => dialog()?.querySelector('progress'), 10000)
  await t.sleep(500)
  t.check('a reading is under way as the program closes', !!dialog()?.querySelector('progress'))
}
