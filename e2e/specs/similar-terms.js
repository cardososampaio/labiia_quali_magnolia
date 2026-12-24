// "Similar terms" in Find and in the Query Builder: suggestions by sense with
// how often each is in the documents, an example in context, only what is
// ticked searched for, and the saved query keeps the terms.
// similar-terms.after.js reopens the project and runs it again.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const queries = (await t.module('stores/query-store')).useQueryStore
  const { t: tr } = await t.module('i18n/index')

  const shot = async (name) => { if (!window.__shots) return; await t.sleep(700); t.log('SHOT ' + name); await t.sleep(1800) }
  const shown = (sel, root = document) => [...root.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label, root = document) => shown('button', root).find((b) => text(b) === label)
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
  const type = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const choose = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }

  await t.call('automation_set_size', { width: 1366, height: 768 })
  const CONTENT = 'Sinto medo de ir ao posto. O receio aumenta à noite, e o temor também.\n' +
    'Os medos de minha mãe são outros: ela receia a fila e teme perder a consulta.\n' +
    'O cansaço é grande; estou cansada, e o esgotamento chega. A fadiga e os cansaços se somam.\n'
  const guid = docs.getState().addSource('Medo e cansaço.txt', CONTENT)
  docs.getState().viewDocument(guid)
  await t.sleep(800)

  /** Whole-word, case-insensitive occurrences of any of `forms` in `content`. */
  const occurrences = (forms, content) => {
    const words = content.toLowerCase().match(/[\p{L}\p{M}\p{N}_]+/gu) ?? []
    const wanted = new Set(forms.map((f) => f.toLowerCase()))
    return words.filter((w) => wanted.has(w)).length
  }
  const inAll = (forms) => docs.getState().sources.reduce((n, s) => n + occurrences(forms, docs.getState().sourceContents[s.guid] ?? ''), 0)

  const dialog = () => shown('.similar-terms')[0]
  const rows = () => shown('li', dialog()).map((li) => ({ li, box: li.querySelector('input[type="checkbox"]'), term: li.querySelector('label span')?.textContent, note: text(li.querySelector('.similar-note')) })).filter((r) => r.box)
  const countsOf = (note) => (note.match(/\d+/g) ?? []).map(Number)
  const ready = () => t.until(() => dialog() && !dialog().querySelector('.similar-results > .similar-note')?.textContent.includes('…') && dialog().querySelector('.similar-sense'), 30000)

  // ── From Find ───────────────────────────────────────────────────────
  key(document.body, 'f', { code: 'KeyF', ctrlKey: true })
  const find = () => shown('.modal').find((m) => text(m.querySelector('h2')) === tr('find.title'))
  t.check('Ctrl+F opens Find', !!(await t.until(find, 5000)))
  const searchBox = find().querySelector('input[type="text"]')
  type(searchBox, 'medo')
  await t.sleep(300)
  const open = button(tr('labiia.similar.open'), find())
  t.check('Find offers "Similar terms"', !!open)
  open.focus()
  t.press(open)
  t.check('the window opens with the word', !!(await t.until(dialog, 5000)) && dialog().querySelector('.similar-words input').value === 'medo')
  t.check('with the keyboard in the word field', document.activeElement === dialog().querySelector('.similar-words input'))
  choose(dialog().querySelector('select'), 'pt')
  t.check('suggestions come', !!(await ready()), text(dialog()).slice(0, 300))
  await t.sleep(500)
  const all = rows()
  const own = all.find((r) => r.term === 'medo')
  t.check('my word is ticked, the suggestions are not', !!own?.box.checked && all.filter((r) => r.term !== 'medo').every((r) => !r.box.checked), all.filter((r) => r.box.checked).map((r) => r.term).join())
  t.check('"medo" counts its forms: medo, medos', countsOf(own.note)[0] === inAll(['medo', 'medos']), `${own.note} / ${inAll(['medo', 'medos'])}`)
  t.check('a sense offers "temor"', all.some((r) => r.term === 'temor'), all.map((r) => r.term).join(', ').slice(0, 300))
  const example = button(tr('labiia.similar.example'), all.find((r) => r.term === 'temor')?.li)
  example && t.press(example)
  await t.sleep(400)
  t.check('the example shows the word in its sentence', text(dialog().querySelector('.similar-example mark')).toLowerCase().startsWith('temor'), text(dialog().querySelector('.similar-example')))
  t.check('the window fits the screen', dialog().getBoundingClientRect().bottom <= innerHeight + 1 && dialog().getBoundingClientRect().top >= -1, JSON.stringify(dialog().getBoundingClientRect()))
  await shot('similar-find')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('similar-find-dark')
  document.documentElement.setAttribute('data-theme', 'windows')

  // The other two dictionaries, chosen by the language of the word.
  for (const [language, word, synonym] of [['es', 'miedo', 'temor'], ['en', 'fear', 'dread']]) {
    choose(dialog().querySelector('select'), language)
    type(dialog().querySelector('.similar-words input'), word)
    t.press(button(tr('labiia.similar.lookUp'), dialog()))
    await t.sleep(300)
    await ready()
    const offered = await t.until(() => rows().find((r) => r.term === synonym), 20000)
    t.check(`in ${language}, "${word}" offers "${synonym}"`, !!offered, rows().map((r) => r.term).join(', ').slice(0, 300))
  }

  const lastButton = dialog().querySelector('.modal-actions button:last-of-type')
  lastButton.focus()
  key(lastButton, 'Tab')
  t.check('Tab past the last button stays in the window', dialog().contains(document.activeElement) && document.activeElement !== lastButton, document.activeElement?.outerHTML.slice(0, 120))
  key(dialog(), 'Escape')
  t.check('Escape closes only "Similar terms"', !!(await t.until(() => !dialog(), 3000)) && !!find())
  await t.sleep(200)
  t.check('and the keyboard is back on its button', document.activeElement === button(tr('labiia.similar.open'), find()), document.activeElement?.outerHTML.slice(0, 120))

  t.press(button(tr('labiia.similar.open'), find()))
  await t.until(dialog, 5000)
  choose(dialog().querySelector('select'), 'pt')
  await ready()
  await t.sleep(500)
  rows().find((r) => r.term === 'temor').box.click()
  await t.sleep(300)
  t.check('the button counts what is ticked', !!button(tr('labiia.similar.search', { n: 2 }), dialog()), text(dialog().querySelector('.modal-actions')))
  t.press(button(tr('labiia.similar.search', { n: 2 }), dialog()))
  await t.until(() => !dialog(), 3000)
  t.check('Find takes the ticked terms', find()?.querySelector('input[type="text"]').value === 'medo, temor', find()?.querySelector('input[type="text"]').value)
  const forms = shown('li', find()).map((li) => text(li).replace('×', '').trim())
  t.check('with their forms, and no others', forms.includes('medos') && forms.includes('temores') && !forms.includes('receio'), forms.join())
  await shot('similar-find-forms')
  key(find().querySelector('input[type="text"]'), 'Enter')
  await t.until(() => queries.getState().isActive && !queries.getState().isLoading, 20000)
  const found = queries.getState().results
  t.check('the search finds exactly those forms', found.length === occurrences(forms, CONTENT) && found.length >= 3, `${found.length} / ${occurrences(forms, CONTENT)}: ${found.map((r) => r.matchedForm).join()}`)

  // ── From the Query Builder, saved ───────────────────────────────────
  const tab = shown('.ribbon-tab')[0]
  tab && t.press(tab)
  await t.sleep(300)
  const ribbon = await t.until(() => shown('.ribbon-btn').find((b) => text(b.querySelector('.ribbon-label')) === tr('toolbar.query')), 3000)
  t.check('the ribbon opens a query', !!ribbon, shown('.ribbon-label').map(text).join())
  t.press(ribbon)
  const palette = await t.until(() => shown('button').find((b) => text(b) === '+ ' + tr('queryBuilder.kind.text')), 8000)
  t.check('the query builder opens', !!palette, shown('button').map(text).filter(Boolean).slice(0, 60).join('|'))
  t.press(palette)
  const opener = await t.until(() => button(tr('labiia.similar.open')), 5000)
  t.check('the text box offers "Similar terms"', !!opener)
  t.press(opener)
  await t.until(dialog, 5000)
  choose(dialog().querySelector('select'), 'pt')
  type(dialog().querySelector('.similar-words input'), 'cansaço')
  t.press(button(tr('labiia.similar.lookUp'), dialog()))
  await t.sleep(300)
  await ready()
  await t.sleep(500)
  const terms = rows()
  const fadiga = terms.find((r) => r.term === 'fadiga') ?? terms.find((r) => r.term === 'esgotamento')
  t.check('suggestions for "cansaço" include a word of the text', !!fadiga, terms.map((r) => r.term).join(', '))
  fadiga?.box.click()
  await t.sleep(200)
  t.press(button(tr('labiia.similar.search', { n: 2 }), dialog()))
  await t.until(() => !dialog(), 3000)
  await t.sleep(500)
  await shot('similar-builder')
  // A new box starts loose: its menu connects it to the result.
  const node = shown('[data-query-node]').find((n) => n.querySelector('input')?.value.startsWith('cansaço'))
  const box = node.getBoundingClientRect()
  node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: box.left + 20, clientY: box.top + 10 }))
  const target = await t.until(() => shown('.context-menu-item').find((e) => text(e) === tr('queryBuilder.kind.result')), 3000)
  t.check('the box can be connected from its menu', !!target, shown('.context-menu-item').map(text).join(' | '))
  target && t.press(target)
  await t.sleep(400)
  const save = await t.until(() => shown('.analysis-header button, button').filter((b) => text(b) === tr('queryBuilder.save') && !b.disabled).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0], 5000)
  t.check('the query can be saved', !!save)
  t.press(save)
  const modal = await t.until(() => shown('.modal').find((m) => text(m.querySelector('h2')) === tr('queryBuilder.save')), 3000)
  type(modal.querySelector('input'), 'Cansaço e parecidos')
  await t.sleep(200)
  t.press(button(tr('common.save'), modal))
  const saved = await t.until(() => queries.getState().savedQueries.find((q) => q.name === 'Cansaço e parecidos'), 5000)
  t.check('the saved query keeps the terms and their forms', !!saved && saved.query.codeCondition.terms?.includes('cansaço') && saved.query.codeCondition.forms?.includes('cansaços'), JSON.stringify(saved?.query.codeCondition).slice(0, 300))
  const project = (await t.module('stores/project-store')).useProjectStore
  key(document.body, 's', { code: 'KeyS', ctrlKey: true })
  t.check('the project saves', !!(await t.until(() => !project.getState().isDirty, 30000)))
  localStorage.setItem('e2e-similar', JSON.stringify({ forms: saved?.query.codeCondition.forms, count: inAll(saved?.query.codeCondition.forms ?? []) }))
}
