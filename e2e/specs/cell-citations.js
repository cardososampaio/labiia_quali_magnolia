// Citations in the Framework Matrix: beside the cell being written, the
// passages behind it, each cited for what it does to the text. The cell says
// how many it cites and that its passages changed since it was written, and
// the text stays as the person wrote it.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const tabs = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const undo = (await t.module('stores/undo-store')).useUndoStore
  const tabIds = await t.module('utils/tab-ids')
  const { createCase } = await t.module('labiia/cases/edit')
  const { labiiaData } = await t.module('labiia/state/store')

  const TEXT = 'Nina: O ônibus demora. Nina: Hoje veio logo. Otto: Vou a pé.'
  const bus = codes.getState().addCode('Transporte', '#aa3300')
  const nina = createCase('Nina', { role: 'participant' })
  const guid = docs.getState().addSource('Conversa', TEXT)
  const mark = (words, code) => {
    const at = TEXT.indexOf(words)
    docs.getState().addCodingToSelection(guid, docs.getState().addSelection(guid, at, at + words.length, words), code)
  }
  mark('O ônibus demora. Nina: Hoje veio logo.', nina)
  mark('O ônibus demora.', bus)
  mark('Vou a pé.', bus)
  await t.sleep(600)

  const tabId = tabIds.makeAnalysisTabId('framework-matrix', 'e2e-citations')
  tabs.getState().add(tabId, { toolType: 'framework-matrix', title: 'x', poppedOut: false, config: { rows: [{ kind: 'case', caseGuid: nina }], codeGuids: [bus], summaries: {}, collapsed: [] } })
  docs.getState().openToolTab(tabId)
  const area = () => [...document.querySelectorAll('textarea')].filter(t.visible).find((x) => x.closest('td'))
  const cell = await t.until(area, 10000)
  t.check('the matrix is open', !!cell)
  const type = (el, text) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const button = () => [...document.querySelectorAll('.labiia-cite-button')].find(t.visible)
  t.check('a cell nobody is in has no button', !button())
  cell.focus()
  type(cell, 'Depende do ônibus')
  t.check('the cell being written offers its passages', !!(await t.until(button, 5000)))
  button().click()
  const panel = () => document.querySelector('.labiia-cite-panel')
  t.check('they open beside the matrix', !!(await t.until(panel, 5000)))
  const [m, p] = [area().closest('td').getBoundingClientRect(), panel().getBoundingClientRect()]
  t.check('without covering the cell', m.left < p.left && p.right <= window.innerWidth + 1, `${m.left} ${p.left} ${p.right}`)
  const items = () => [...panel().querySelectorAll('li')]
  t.check('only what the person says', items().length === 1 && items()[0].textContent.includes('O ônibus demora.') && !panel().textContent.includes('Vou a pé'), panel().textContent)
  t.check('and that nothing changed since', panel().querySelector('[role=status]')?.textContent.includes('the same') === true, panel().textContent)

  const choose = (select, value) => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }
  choose(items()[0].querySelector('select'), 'supports')
  t.check('a passage is cited for what it does', !!(await t.until(() => labiiaData().citations[0]?.role === 'supports', 3000)))
  t.check('the cell says how many it cites', !!(await t.until(() => button()?.textContent === '1', 3000)), button()?.textContent)
  const note = await t.until(() => items()[0].querySelector('textarea'), 3000)
  await t.sleep(700) // Undo joins what is done within half a second.
  note.focus()
  type(note, 'Fala do dia a dia')
  note.blur()
  t.check('with a note', !!(await t.until(() => labiiaData().citations[0].note === 'Fala do dia a dia', 3000)))
  undo.getState().undo()
  t.check('that Undo takes back alone', !!(await t.until(() => labiiaData().citations.length === 1 && !labiiaData().citations[0].note && items()[0].querySelector('textarea').value === '', 3000)))

  mark('Hoje veio logo.', bus)
  t.check('the cell says its passages changed', !!(await t.until(() => button()?.classList.contains('changed'), 5000)))
  t.check('and the panel what changed', !!(await t.until(() => panel().querySelector('[role=status]').textContent.includes('1 came in') && items().length === 2, 3000)), panel().textContent)
  t.check('the text is the one that was written', area().value === 'Depende do ônibus')
  panel().querySelectorAll('input[type=radio]')[1].click()
  t.check('only the cited ones, when asked', !!(await t.until(() => items().length === 1 && items()[0].classList.contains('cited'), 3000)))
  panel().querySelector('[role=status] button').click()
  t.check('after a look, the text stands', !!(await t.until(() => !button().classList.contains('changed'), 3000)))
  ;[...items()[0].querySelectorAll('button')].find((b) => b.textContent.trim() === 'Open in the document').click()
  t.check('a cited passage opens in its document', !!(await t.until(() => docs.getState().viewedDocumentGuid === guid, 5000)))
}
