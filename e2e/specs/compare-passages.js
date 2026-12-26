// Compare passages: from Codes in Documents, two people who mean different
// things by the same code are read side by side, each passage with who says
// it and where. The text around a passage is told apart from it, and the
// table comes back as it was.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const tabs = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const tabIds = await t.module('utils/tab-ids')
  const { createCase } = await t.module('labiia/cases/edit')
  const { emptyDocumentFilter } = await t.module('utils/document-graph')

  const TEXT = 'Nina: A escola é boa porque fica perto. Otto: A escola é ruim porque é fria.'
  const school = codes.getState().addCode('Escola', '#aa3300')
  const nina = createCase('Nina', { role: 'participant' })
  const otto = createCase('Otto', { role: 'participant' })
  const guid = docs.getState().addSource('Conversa', TEXT)
  const mark = (words, code) => {
    const at = TEXT.indexOf(words)
    docs.getState().addCodingToSelection(guid, docs.getState().addSelection(guid, at, at + words.length, words), code)
  }
  mark('A escola é boa porque fica perto.', nina)
  mark('A escola é ruim porque é fria.', otto)
  mark('A escola é boa', school)
  mark('A escola é ruim', school)
  mark('perto. Otto: A escola', school)
  await t.sleep(600)

  const tabId = tabIds.makeAnalysisTabId('codes-in-documents', 'e2e-compare')
  tabs.getState().add(tabId, { toolType: 'codes-in-documents', title: 'x', poppedOut: false, config: { codeGuids: [school], groupBy: [{ kind: 'cases' }], docFilter: { ...emptyDocumentFilter(), sourceGuids: [guid] } } })
  docs.getState().openToolTab(tabId)
  const button = (label, root = document) => [...root.querySelectorAll('button')].filter(t.visible).find((b) => b.textContent.trim() === label)
  const start = await t.until(() => button('Compare passages'), 10000)
  t.check('the table offers the comparison', !!start && !start.disabled)
  start.click()
  const view = () => document.querySelector('.labiia-compare')
  await t.until(view, 5000)
  const cell = (name) => [...(view()?.querySelectorAll('.labiia-compare-cell') ?? [])].find((c) => c.querySelector('h5').firstChild.textContent.trim() === name)
  for (const label of view().querySelectorAll('fieldset:first-child label')) {
    const box = label.querySelector('input')
    if (box.checked !== ['Nina', 'Otto'].includes(label.textContent.trim())) { box.click(); await t.sleep(200) }
  }
  t.check('two people side by side', !!(await t.until(() => view().querySelectorAll('.labiia-compare-cell').length === 2 && cell('Nina') && cell('Otto'), 5000)), view().textContent)
  const [a, b] = [cell('Nina').getBoundingClientRect(), cell('Otto').getBoundingClientRect()]
  t.check('one beside the other', Math.abs(a.top - b.top) < 2 && (a.right <= b.left + 1 || b.right <= a.left + 1))
  t.check('each with who speaks and the document', cell('Nina').querySelector('h6').textContent === 'NinaConversa' && cell('Otto').querySelector('h6').textContent === 'OttoConversa', cell('Nina').querySelector('h6').textContent)
  t.check('and only what is theirs', cell('Nina').textContent.includes('A escola é boa') && !cell('Nina').textContent.includes('A escola é ruim') && cell('Otto').textContent.includes('A escola é ruim'))
  t.check('what the other says in a shared passage is lighter', cell('Nina').querySelector('.others')?.textContent.includes('Otto: A escola') === true, cell('Nina').innerHTML)

  button('See around it', cell('Otto')).click()
  await t.sleep(300)
  t.check('the text around it is told apart', cell('Otto').querySelectorAll('.context').length > 0 && ![...cell('Otto').querySelectorAll('mark')].some((m) => m.querySelector('.context')))
  view().scrollIntoView()
  await t.sleep(300)
  button('Back to the table').click()
  t.check('the table comes back', !!(await t.until(() => !view() && button('Compare passages'), 3000)))
  button('Compare passages').click()
  await t.until(view, 3000)
  button('Open in the document', view()).click()
  t.check('a passage opens in its document', !!(await t.until(() => docs.getState().viewedDocumentGuid === guid, 5000)))
}
