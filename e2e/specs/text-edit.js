// Correcting an imported document's text: what was coded, a case's speech, a
// record's evidence, a memo and a saved quote move with the words; losing any
// of them is said first; the whole edit is one Undo step. text-edit.after.js
// reopens the project and checks the places again.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const memos = (await t.module('stores/memo-store')).useMemoStore
  const quotes = (await t.module('stores/quote-store')).useQuoteStore
  const undo = (await t.module('stores/undo-store')).useUndoStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const cases = await t.module('labiia/cases/edit')
  const records = await t.module('labiia/records/edit')
  const { t: tr } = await t.module('i18n/index')

  const shot = async (name) => { if (!window.__shots) return; await t.sleep(700); t.log('SHOT ' + name); await t.sleep(2500) }
  const shown = (sel, root = document) => [...root.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label, root = document) => shown('button', root).find((b) => text(b) === label)
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
  const asked = []
  let confirmAnswer = true
  window.api.askConfirm = async (m) => { asked.push(m); return confirmAnswer }
  const messages = []
  window.api.showMessage = async (m) => { messages.push(String(m)) }

  await t.call('automation_set_size', { width: 1366, height: 768 })

  const ORIGINAL = '# Relato\n\n' +
    'Ana: a fila começa **cedo** no posto 😀 e demora.\n' +
    'Bia: ninguém avisa o horário das consultas.\n' +
    'Ana: depois fomos embora para casa.\n\n' +
    '## Segundo dia\n\n' +
    'Bia: o remédio faltou de novo na farmácia.\n'
  const guid = docs.getState().addSource('Relato.md', ORIGINAL, 'markdown')
  const code = (name, colour) => codes.getState().addCode(name, colour)
  const queixa = code('Queixa', '#aa3344')
  const aviso = code('Aviso', '#3366aa')
  const saida = code('Saida', '#338855')

  const cp = (s) => Array.from(s).length
  const rangeOf = (content, phrase) => {
    const i = content.indexOf(phrase)
    if (i < 0) throw new Error(`"${phrase}" is not in the text`)
    const start = cp(content.slice(0, i))
    return { start, end: start + cp(phrase) }
  }
  const slice = (content, s) => Array.from(content).slice(s.startPosition ?? s.start, s.endPosition ?? s.end).join('')
  const code_ = (phrase, codeGuid) => {
    const r = rangeOf(ORIGINAL, phrase)
    const sel = docs.getState().addSelection(guid, r.start, r.end, phrase)
    docs.getState().addCodingToSelection(guid, sel, codeGuid)
    return sel
  }
  const kept = {
    queue: code_('a fila começa **cedo** no posto 😀', queixa),
    warn: code_('ninguém avisa o horário das consultas', aviso),
    home: code_('depois fomos embora para casa', saida),
    medicine: code_('o remédio faltou de novo na farmácia', queixa)
  }
  // Ana's speech, as a case.
  const ana = cases.createCase('Ana', { role: 'participant' })
  cases.markSpeech(ana, guid, [rangeOf(ORIGINAL, 'a fila começa **cedo** no posto 😀 e demora.'), rangeOf(ORIGINAL, 'depois fomos embora para casa.')])
  // A record with evidence in two places.
  const type = records.createRecordType({ name: 'Barreira', fields: [{ name: 'Tipo', type: 'text' }] })
  const passage = (phrase) => ({ sourceGuid: guid, ...rangeOf(ORIGINAL, phrase), text: phrase, selectionGuid: '' })
  records.createRecord({ typeGuid: type, passages: [passage('a fila começa **cedo**'), passage('o remédio faltou de novo')] })
  memos.getState().addMemo('content', 'Sobre o aviso', { sourceGuid: guid, ...(() => { const r = rangeOf(ORIGINAL, 'ninguém avisa'); return { startPosition: r.start, endPosition: r.end } })(), content: 'anotar' })
  const medicine = rangeOf(ORIGINAL, 'o remédio faltou')
  quotes.getState().addQuote(guid, 'Relato.md', medicine.start, medicine.end, 'o remédio faltou')

  docs.getState().viewDocument(guid)
  await t.sleep(1000)

  const snapshot = () => ({
    content: docs.getState().sourceContents[guid],
    selections: docs.getState().sources.find((s) => s.guid === guid).selections.map((s) => [s.guid, s.startPosition, s.endPosition, s.codings.map((c) => c.codeGuid).sort().join()]),
    records: state.getState().data.records.map((r) => r.evidence.map((e) => [e.start, e.end, e.text])),
    memos: memos.getState().memos.filter((m) => m.sourceGuid === guid).map((m) => [m.startPosition, m.endPosition]),
    quotes: quotes.getState().quotes.filter((q) => q.sourceGuid === guid).map((q) => [q.startPosition, q.endPosition, q.text])
  })
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  /** What each thing that points into the text reads now. */
  const reads = () => {
    const content = docs.getState().sourceContents[guid]
    const source = docs.getState().sources.find((s) => s.guid === guid)
    const by = (sel) => { const s = source.selections.find((x) => x.guid === sel); return s ? slice(content, s) : null }
    return {
      queue: by(kept.queue), warn: by(kept.warn), home: by(kept.home), medicine: by(kept.medicine),
      speech: source.selections.filter((s) => s.codings.some((c) => c.codeGuid === ana)).map((s) => slice(content, s)),
      evidence: state.getState().data.records[0].evidence.map((e) => (e.start === undefined ? null : slice(content, e))),
      memo: memos.getState().memos.filter((m) => m.sourceGuid === guid).map((m) => slice(content, m)),
      quote: quotes.getState().quotes.filter((q) => q.sourceGuid === guid).map((q) => slice(content, q))
    }
  }

  const toggle = () => shown('.labiia-text-edit-toggle')[0]
  const field = () => shown('.labiia-text-edit-field')[0]
  const type_ = (value) => {
    const el = field()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const review = () => shown('[role="alertdialog"]')[0]

  // ── Cancel, and nothing changes ─────────────────────────────────────
  const before = snapshot()
  t.check('a Markdown document offers to edit its text', !!toggle())
  t.press(toggle())
  t.check('the text becomes a field with the Markdown marks', !!(await t.until(field, 5000)) && field().value === ORIGINAL)
  t.check('with the keyboard in it', document.activeElement === field())
  t.check('coding is off while editing', !shown('.text-document')[0])
  await shot('text-edit')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('text-edit-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  type_(ORIGINAL + 'mais')
  confirmAnswer = false
  t.press(button(tr('common.cancel'), shown('.labiia-text-edit')[0]))
  await t.sleep(400)
  t.check('cancelling a changed text asks, and staying keeps what was typed', asked.length === 1 && field()?.value === ORIGINAL + 'mais')
  // Another document and back: the draft is kept.
  docs.getState().viewDocument(docs.getState().sources.find((s) => s.name === 'Interview - Ana.txt').guid)
  await t.sleep(600)
  docs.getState().viewDocument(guid)
  await t.until(field, 5000)
  t.check('another document and back: the draft is still there', field()?.value === ORIGINAL + 'mais', field()?.value.slice(-20))
  confirmAnswer = true
  t.press(button(tr('common.cancel'), shown('.labiia-text-edit')[0]))
  t.check('discarding leaves the text as it was', !!(await t.until(() => !field(), 3000)) && same(snapshot(), before))

  // ── Edits that only move things ─────────────────────────────────────
  undo.getState().clearHistory()
  t.press(toggle())
  await t.until(field, 5000)
  let edited = ORIGINAL.replace('# Relato', '# 🎉 Relato revisto').replace('a fila começa', 'Hoje, a fila começa')
  type_(edited)
  t.press(button(tr('labiia.textEdit.done'), shown('.labiia-text-edit')[0]))
  t.check('inserting outside what is coded needs no warning', !!(await t.until(() => !field(), 5000)) && !review())
  t.check('the text is the new one', docs.getState().sourceContents[guid] === edited)
  let now = reads()
  t.check('everything still reads what it read', now.queue === 'a fila começa **cedo** no posto 😀' && now.warn === 'ninguém avisa o horário das consultas' && now.medicine === 'o remédio faltou de novo na farmácia' && now.speech.length === 2 && now.evidence.join('|') === 'a fila começa **cedo**|o remédio faltou de novo' && now.memo[0] === 'ninguém avisa' && now.quote[0] === 'o remédio faltou', JSON.stringify(now))
  t.check('it was one Undo step', undo.getState().undoStack.length === 1, String(undo.getState().undoStack.length))
  await t.sleep(500)
  const rendered = shown('.text-document')[0]
  // The marks stay in the text, drawn with no size: only what is seen counts.
  const seen = (root) => {
    if (!root) return ''
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let out = ''
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (getComputedStyle(node.parentElement).fontSize !== '0px') out += node.nodeValue
    }
    return out
  }
  t.check('the Markdown still renders: heading and bold', seen(rendered).includes('Segundo dia') && !seen(rendered).includes('**') && !seen(rendered).includes('# '), seen(rendered).slice(-300))

  // ── Edits that change and lose ──────────────────────────────────────
  const middle = snapshot()
  t.press(toggle())
  await t.until(field, 5000)
  edited = edited.replace('começa **cedo**', 'começa muito **cedo**').replace('ninguém avisa o horário das consultas', 'ninguém informa o horário das consultas')
    .replace('Ana: depois fomos embora para casa.\n', '').replace('de novo na farmácia', 'de novo 😕 na farmácia')
  type_(edited)
  t.press(button(tr('labiia.textEdit.done'), shown('.labiia-text-edit')[0]))
  t.check('losing coded text is said first', !!(await t.until(review, 5000)), String(messages))
  const said = text(review())
  t.log(said)
  t.check('the passage removed, the changed ones, the case, the record and the memo are named', said.includes('Saida') && said.includes('Ana') && said.includes(tr('labiia.textEdit.review.records', { count: 1 })) && said.includes('Queixa'))
  t.check('the keyboard is on "Keep editing"', document.activeElement === button(tr('labiia.textEdit.review.back'), review()))
  await shot('text-edit-review')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('text-edit-review-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  key(review(), 'Escape')
  t.check('Escape goes back to editing, with the draft', !!(await t.until(() => !review(), 3000)) && field()?.value === edited)
  t.check('and nothing was written yet', same(snapshot(), middle))
  await t.until(() => document.activeElement === field(), 2000)
  t.check('with the keyboard back in the text', document.activeElement === field(), document.activeElement?.outerHTML.slice(0, 100))
  t.press(button(tr('labiia.textEdit.done'), shown('.labiia-text-edit')[0]))
  await t.until(review, 5000)
  t.press(button(tr('labiia.textEdit.review.continue'), review()))
  t.check('"Finish anyway" writes it', !!(await t.until(() => !field() && docs.getState().sourceContents[guid] === edited, 30000)))
  now = reads()
  t.check('changed passages take the new words; the removed one is gone', now.queue === 'a fila começa muito **cedo** no posto 😀' && now.warn === 'ninguém informa o horário das consultas' && now.home === null && now.medicine === 'o remédio faltou de novo 😕 na farmácia', JSON.stringify(now))
  t.check('the case keeps only the speech that is left', now.speech.length === 1 && now.speech[0].startsWith('a fila começa muito'), JSON.stringify(now.speech))
  t.check('the record evidence follows', now.evidence.join('|') === 'a fila começa muito **cedo**|o remédio faltou de novo', JSON.stringify(now.evidence))
  t.check('the memo and the quote follow', now.memo[0] === 'ninguém informa' && now.quote[0] === 'o remédio faltou', JSON.stringify([now.memo, now.quote]))
  t.check('the history says the text was edited', state.getState().events.some((e) => e.scope === 'text-edit'), JSON.stringify(state.getState().events.slice(-3).map((e) => e.scope)))

  const after = snapshot()
  key(document.body, 'z', { code: 'KeyZ', ctrlKey: true })
  await t.sleep(1000)
  t.check('one Ctrl+Z brings back text, codings, case, evidence, memo and quote', same(snapshot(), middle), JSON.stringify(snapshot()).slice(0, 300))
  key(document.body, 'z', { code: 'KeyZ', ctrlKey: true, shiftKey: true })
  await t.sleep(1000)
  t.check('and Redo puts them forward again', same(snapshot(), after))

  // ── Ctrl+S concludes and saves ──────────────────────────────────────
  t.press(toggle())
  await t.until(field, 5000)
  edited = edited.replace('## Segundo dia', '## Segundo dia, à tarde')
  type_(edited)
  key(field(), 's', { code: 'KeyS', ctrlKey: true })
  t.check('Ctrl+S concludes the edit', !!(await t.until(() => !field() && docs.getState().sourceContents[guid] === edited, 8000)))
  t.check('and saves', !!(await t.until(() => !project.getState().isDirty, 30000)))

  // Restore points: one was made before the edit that lost something.
  const { snapshotApi } = await t.module('labiia/snapshots/api')
  const { points } = await snapshotApi.list(project.getState().filePath)
  t.check('a restore point was made before the passage was lost', points.some((p) => p.automatic), JSON.stringify(points.map((p) => p.label ?? p.reason)))

  localStorage.setItem('e2e-text-edit', JSON.stringify({ guid, reads: reads() }))
}
