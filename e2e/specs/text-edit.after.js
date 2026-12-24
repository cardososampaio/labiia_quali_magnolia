// Runs after text-edit.js, in a fresh window on the same project: the edited
// text and every place in it came back.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const memos = (await t.module('stores/memo-store')).useMemoStore
  const quotes = (await t.module('stores/quote-store')).useQuoteStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const was = JSON.parse(localStorage.getItem('e2e-text-edit') ?? 'null')
  t.check('the first run left what it read', !!was)
  if (!was) return
  await t.until(() => state.getState().data.records.length > 0, 10000)
  const source = docs.getState().sources.find((s) => s.name === 'Relato.md')
  const content = docs.getState().sourceContents[source.guid]
  const slice = (s) => Array.from(content).slice(s.startPosition ?? s.start, s.endPosition ?? s.end).join('')
  const now = source.selections.map(slice)
  const expected = [was.reads.queue, was.reads.warn, was.reads.medicine, ...was.reads.speech]
  t.check('every coded passage reads the same after reopening', expected.every((x) => now.includes(x)), JSON.stringify(now))
  t.check('the record evidence too', state.getState().data.records[0].evidence.map((e) => (e.start === undefined ? null : slice(e))).join('|') === was.reads.evidence.join('|'))
  t.check('the memo and the quote too', memos.getState().memos.filter((m) => m.sourceGuid === source.guid).map(slice).join() === was.reads.memo.join() && quotes.getState().quotes.filter((q) => q.sourceGuid === source.guid).map(slice).join() === was.reads.quote.join(),
    JSON.stringify([memos.getState().memos.filter((m) => m.sourceGuid === source.guid).map(slice), quotes.getState().quotes.filter((q) => q.sourceGuid === source.guid).map(slice)]))
  docs.getState().viewDocument(source.guid)
  // The marks stay in the text, drawn with no size: only what is seen counts.
  const seen = () => {
    const root = [...document.querySelectorAll('.text-document')].find((e) => e.getClientRects().length > 0)
    if (!root) return ''
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let out = ''
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (getComputedStyle(node.parentElement).fontSize !== '0px') out += node.nodeValue
    }
    return out
  }
  t.check('it opens as Markdown', !!(await t.until(() => seen().includes('Segundo dia, à tarde') && !seen().includes('**') && !seen().includes('# '), 8000)), seen().slice(-300))
  localStorage.removeItem('e2e-text-edit')
}
