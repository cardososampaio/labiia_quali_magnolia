// The AI drafts the summary of a cell of the Framework Matrix: what will be
// sent is only what the person of the row says, the draft waits beside the
// cell, and only the person takes it there. What the person wrote stays, and
// refusing changes nothing. No service is reached: the test answers for it.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const tabs = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const ai = (await t.module('stores/ai-store')).useAiStore
  const redaction = await t.module('labiia/redaction/index')
  const tabIds = await t.module('utils/tab-ids')
  const { createCase } = await t.module('labiia/cases/edit')
  const { labiiaData } = await t.module('labiia/state/store')
  const { t: tr } = await t.module('i18n/index')
  const d = (key, params) => tr(`labiia.ai.draft.${key}`, params)

  const said = []
  window.api.showMessage = async (message) => { said.push(message) }

  const TEXT = 'Nina: O ônibus da Rua Azul demora. Otto: Vou a pé. Nina: Minha saúde piorou.'
  const bus = codes.getState().addCode('Transporte', '#aa3300')
  const body = codes.getState().addCode('Corpo', '#0033aa')
  const nina = createCase('Nina', { role: 'participant' })
  const otto = createCase('Otto', { role: 'participant' })
  const guid = docs.getState().addSource('Conversa', TEXT)
  const mark = (words, code) => {
    const at = TEXT.indexOf(words)
    docs.getState().addCodingToSelection(guid, docs.getState().addSelection(guid, at, at + words.length, words), code)
  }
  mark('O ônibus da Rua Azul demora.', nina)
  mark('Minha saúde piorou.', nina)
  mark('Vou a pé.', otto)
  // One passage over what both say.
  mark('O ônibus da Rua Azul demora. Otto: Vou a pé.', bus)
  mark('Minha saúde piorou.', body)
  redaction.setTerms([{ text: 'Rua Azul', replacement: 'Rua 1' }])

  const sent = []
  const seen = []
  let reply = {}
  window.api.ai = {
    ...window.api.ai,
    keyStatus: async () => [{ service: 'openai', saved: true }],
    chatgptStatus: async () => null,
    settingsGet: async () => ({ ollamaUrl: '', firstSendSeen: [...seen] }),
    settingsSet: async (patch) => { if (patch.firstSendSeen) seen.splice(0, seen.length, ...patch.firstSendSeen); return {} },
    listModels: async () => [{ id: 'modelo-simulado' }],
    complete: async (_model, system, prompt) => { sent.push({ system, prompt }); return JSON.stringify(reply) }
  }
  await t.sleep(600)

  const tabId = tabIds.makeAnalysisTabId('framework-matrix', 'e2e-draft')
  tabs.getState().add(tabId, { toolType: 'framework-matrix', title: 'x', poppedOut: false, config: { rows: [{ kind: 'case', caseGuid: nina }], codeGuids: [bus, body], summaries: {}, collapsed: [] } })
  docs.getState().openToolTab(tabId)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const shown = (sel, root = document) => [...root.querySelectorAll(sel)].filter(t.visible)
  const areas = () => shown('td textarea')
  const button = (label, root = document) => shown('button', root).find((b) => text(b) === label)
  const box = () => shown(`[role="dialog"][aria-label="${d('title')}"]`)[0]
  const panel = () => shown('.labiia-cite-panel')[0]
  const waiting = () => shown('.labiia-cite-draft')
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const openPanel = async (i) => {
    areas()[i].focus()
    const cite = await t.until(() => shown('.labiia-cite-button', areas()[i].closest('td'))[0], 5000)
    if (!panel() || !text(panel()).includes(i ? 'Corpo' : 'Transporte')) t.press(cite)
    return t.until(panel, 5000)
  }
  const openBox = async () => { t.press(button(d('open'), panel())); return t.until(box, 5000) }
  const ask = async () => {
    const run = await t.until(() => { const b = button(d('run'), box()); return b && !b.disabled ? b : null }, 8000)
    t.press(run)
    const go = await t.until(() => shown('[role="dialog"], [role="alertdialog"]').length > 1 || button(tr('common.close'), box()), 5000)
    if (go === true) {
      const notice = shown('[role="dialog"], [role="alertdialog"]').pop()
      t.press(shown('button', notice).at(-1))
    }
    return t.until(() => box() && button(tr('common.close'), box()), 8000)
  }

  t.check('the matrix is open', !!(await t.until(() => areas().length === 2, 10000)))
  await openPanel(0)
  t.check('the panel offers a draft', !!button(d('open'), panel()), text(panel()))
  await openBox()
  t.check('the window opens with the keyboard inside', box().contains(document.activeElement))
  t.press(await t.until(() => { const b = button(tr('labiia.ai.fill.preview'), box()); return b && !b.disabled ? b : null }, 5000))
  const preview = await t.until(() => shown('[data-testid="preview-text"]')[0], 5000)
  const promised = preview.textContent
  t.check('what will be sent has only what the row’s person says', promised.includes('demora') && !promised.includes('Vou a pé'), promised)
  t.check('with the masked term covered', !promised.includes('Rua Azul') && promised.includes('█'), promised)
  t.check('and seeing it sends nothing', sent.length === 0)
  shown('.labiia-ai-preview')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await t.until(() => shown('.labiia-ai-preview').length === 0, 3000)

  reply = { summary: 'Nina diz que o ônibus demora.', enough: true, quotes: ['demora.', 'nunca sai de casa'] }
  t.check('the drafts come', !!(await ask()), text(box()))
  t.check('what was sent is what was shown', sent.length === 1 && sent[0].prompt === promised, sent[0]?.prompt)
  t.check('one has a problem, and it is said', text(box()).includes(d('doneFlagged', { count: 1 })), text(box()))
  t.press(button(tr('common.close'), box()))
  await t.until(() => !box() && waiting().length === 1, 5000)
  t.check('the draft waits beside the cell, which is still empty', waiting().length === 1 && areas()[0].value === '', areas()[0].value)
  t.check('with what it rests on and the quote that isn’t there', text(waiting()[0]).includes('demora.') && text(waiting()[0]).includes('nunca sai de casa'), text(waiting()[0]))
  t.press(button(d('refuse'), waiting()[0]))
  await t.until(() => waiting().length === 0, 3000)
  t.check('refusing changes nothing', areas()[0].value === '' && labiiaData().citations.length === 0 && ai.getState().proposals[0].status === 'denied')

  areas()[0].focus()
  set(areas()[0], 'Escrito por mim.')
  await t.sleep(300)
  await openPanel(0)
  await openBox()
  reply = { summary: 'Nina diz que o ônibus demora.', enough: true, quotes: ['demora.'] }
  await ask()
  t.check('what the person wrote is not sent', sent.length === 2 && !(sent[1].system + sent[1].prompt).includes('Escrito por mim'))
  t.press(button(tr('common.close'), box()))
  await t.until(() => waiting().length === 1, 5000)
  t.check('nor changed by the draft', areas()[0].value === 'Escrito por mim.', areas()[0].value)
  t.press(button(d('add'), waiting()[0]))
  await t.until(() => waiting().length === 0, 3000)
  t.check('taking it adds to that text', areas()[0].value === 'Escrito por mim.\nNina diz que o ônibus demora.', areas()[0].value)
  t.check('and cites the passage it rests on', labiiaData().citations.length === 1 && labiiaData().citations[0].role === 'supports')
  const origin = d('fromModel', { model: 'modelo-simulado' })
  t.check('the panel says the text has the AI’s', !!(await t.until(() => text(panel()).includes(origin), 3000)), text(panel()))
  set(areas()[0], 'Agora com as minhas palavras.')
  t.check('until the person edits it', !!(await t.until(() => !text(panel()).includes(origin), 3000)))

  // The whole row: the written cell stays out.
  await openBox()
  t.press(shown('input[type=radio]', box())[1])
  await t.sleep(300)
  t.check('of the row, only the empty cell is asked for', text(box()).includes(tr('labiia.ai.fill.calls', { count: 1 })) && text(box()).includes(d('written', { count: 1 })), text(box()))
  reply = { summary: 'Há só uma menção.', enough: false, quotes: [] }
  await ask()
  t.check('it is about the other theme', sent.length === 3 && sent[2].prompt.includes('Minha saúde piorou.') && !sent[2].prompt.includes('ônibus'), sent[2]?.prompt)
  t.press(button(tr('labiia.ai.fill.openViewer'), box()))
  const viewer = await t.until(() => shown('body *').find((e) => e.children.length === 0 && text(e).includes('Há só uma menção.')), 8000)
  t.check('the Viewer has the draft', !!viewer)
  docs.getState().openToolTab(tabId)
  await t.until(() => areas().length === 2, 8000)
  await openPanel(1)
  t.check('and so has its cell, saying the passages are not enough', !!(await t.until(() => waiting().length === 1 && text(waiting()[0]).includes(d('insufficient')), 5000)), text(panel()))
  t.check('nothing failed on the way', said.length === 0, said.join(' | '))
}
