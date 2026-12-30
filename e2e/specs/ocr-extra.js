// The reader for difficult pages: brought and deleted from the Help tab, never
// downloaded unasked, and a page lying on its side read with it. Needs
// E2E_OCR_DATA (see ocr-extra.prepare.mjs) and the internet: it downloads the
// reader's 13 MB for real.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const { ocrApi } = await t.module('labiia/ocr/api')
  const { t: tr } = await t.module('i18n/index')
  const shot = async (name, wait = 700) => { if (!window.__shots) return; await t.sleep(wait); t.log('SHOT ' + name); await t.sleep(1500) }
  const shown = (sel, root = document) => [...root.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label, root = document) => shown('button', root).find((b) => text(b) === label)
  const dialog = () => shown('.labiia-ocr')[0]
  window.api.askConfirm = async () => true

  await t.call('automation_set_size', { width: 1366, height: 768 })
  if (!(await ocrApi.status()).find((s) => s.code === 'por')?.installed) { t.log('SKIP no language data: set E2E_OCR_DATA'); return }
  t.check('the reader does not come with the program', (await ocrApi.extra.status()).installed === false)

  // ── The Help tab ────────────────────────────────────────────────────
  const ribbon = (await t.module('labiia/ocr/store')).useOcrExtra
  t.press(shown('[role="tab"]').find((b) => text(b) === tr('toolbar.tabHelp')))
  const entry = await t.until(() => shown('.ribbon-body button').find((b) => text(b) === tr('labiia.ocr.extra.ribbon')), 5000)
  t.check('Help has the reader', !!entry)
  await shot('extra-help')
  t.press(entry)
  await t.until(() => dialog() && button(tr('common.close'), dialog()), 5000)
  t.check('its window opens, with the size and where it comes from', ribbon.getState().open && /13 MB.*huggingface\.co/.test(text(dialog())), text(dialog()))
  await shot('extra-window')
  const size = 13
  t.press(button(tr('labiia.ocr.extra.download', { size }), dialog()))
  t.check('it downloads', !!(await t.until(() => button(tr('labiia.ocr.extra.remove'), dialog()), 180000)), text(dialog()))
  t.check('and is on this computer', (await ocrApi.extra.status()).installed === true)
  await shot('extra-installed')
  t.press(button(tr('labiia.ocr.extra.remove'), dialog()))
  t.check('it can be deleted', !!(await t.until(() => button(tr('labiia.ocr.extra.download', { size }), dialog()), 10000)) && (await ocrApi.extra.status()).installed === false)
  t.press(button(tr('common.close'), dialog()))
  await t.until(() => !dialog(), 5000)

  // ── A page on its side ──────────────────────────────────────────────
  const path = ('__E2E_ROOT__/e2e/fixture/scanned-page.jpg').replace(/^\/(?=[A-Za-z]:)/, '')
  await t.call('automation_grant', { path })
  const [f] = await window.api.readTextFiles([path])
  // The program is given the same picture turned a quarter, as a phone may save it.
  const readImage = window.api.readImageFile
  window.api.readImageFile = async (name) => {
    const picture = await createImageBitmap(new Blob([await readImage(name)], { type: 'image/jpeg' }))
    const canvas = document.createElement('canvas')
    canvas.width = picture.height; canvas.height = picture.width
    const c = canvas.getContext('2d')
    c.translate(canvas.width, 0); c.rotate(Math.PI / 2); c.drawImage(picture, 0, 0)
    const jpeg = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9))
    return new Uint8Array(await jpeg.arrayBuffer())
  }
  const guid = docs.getState().addSource('turned.jpg', f.content, 'image', f.formatting)
  await t.until(() => !shown('.import-progress').length, 15000)
  docs.getState().viewDocument(guid)
  await t.sleep(1500)
  const open = async () => {
    t.press(await t.until(() => button(tr('labiia.ocr.menu')), 10000))
    await t.until(dialog, 5000)
    // Portuguese only: the other languages' data is not here.
    for (const [key, on] of [['portuguese', true], ['english', false], ['spanish', false]]) {
      const box = (await t.until(() => shown('label.ocr-check', dialog()).find((l) => text(l) === tr('labiia.lexical.' + key)), 8000)).querySelector('input')
      if (box.checked !== on) { box.click(); await t.sleep(100) }
    }
  }
  await open()
  const kinds = [...dialog().querySelectorAll('input[name="ocr-reader"]')]
  t.check('ordinary pages is what comes chosen', kinds[0].checked && !shown('.ocr-consent', dialog()).length)
  // The choice waits until the program knows what is on this computer.
  t.check('difficult pages can be chosen', !!(await t.until(() => !kinds[1].disabled, 10000)))
  kinds[1].click()
  await t.until(() => shown('.ocr-consent', dialog()).length, 5000)
  t.check('choosing difficult pages says what will be downloaded', /13 MB.*huggingface\.co/.test(shown('.ocr-consent', dialog()).map(text).join(' ')))
  t.check('the window still fits a 1366×768 screen', dialog().getBoundingClientRect().bottom <= innerHeight && dialog().getBoundingClientRect().top >= 0, `${dialog().getBoundingClientRect().top} ${dialog().getBoundingClientRect().bottom}`)
  await shot('extra-choose')
  const area = () => dialog()?.querySelector('.ocr-editor textarea')
  const started = performance.now()
  t.press(button(tr('labiia.ocr.downloadAndRead'), dialog()))
  await t.until(area, 240000)
  t.log(`download and one page in ${Math.round(performance.now() - started)} ms`)
  const read = area()?.value ?? ''
  t.check('the page on its side is read upright', read.includes('Durante três semanas') && read.includes('enfermeira'), read.slice(0, 300) || text(dialog()))
  t.check('a paragraph ends with its last line, however short', read.includes('exigências de produção.') && read.includes('permanece a mesma.'))
  await t.until(() => dialog().querySelector('.ocr-picture img'), 10000)
  await shot('extra-review')
}
