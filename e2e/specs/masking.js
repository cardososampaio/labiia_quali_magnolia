// What a project marks as sensitive never leaves it: every file the program
// writes (reports, coded PDFs, the codebook, memos, the logbook, tables,
// copied rows, the corpus, figures, transcripts and the transparency report)
// is written with masking, opened again and read for the words that must not be
// there. With nothing marked, no export asks anything and files are as before.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const memos = (await t.module('stores/memo-store')).useMemoStore
  const logbook = (await t.module('stores/logbook-store')).useLogbookStore
  const queries = (await t.module('stores/query-store')).useQueryStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const tabs = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const tabIds = await t.module('utils/tab-ids')
  const redaction = await t.module('labiia/redaction/index')
  const { t: tr } = await t.module('i18n/index')
  const { parseSurveyCsv } = await t.module('utils/survey/survey-parser')
  const { loadPdfjs, pdfParams } = await t.module('utils/pdfjs')

  const shot = async (name) => { if (!window.__shots) return; await t.sleep(700); t.log('SHOT ' + name); await t.sleep(2500) }
  const all = (sel, root = document) => [...root.querySelectorAll(sel)]
  const shown = (sel, root = document) => all(sel, root).filter((e) => e.getClientRects().length > 0)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label, root = document) => shown('button', root).find((b) => text(b) === label)
  const set = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  }
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))

  await t.call('automation_set_size', { width: 1366, height: 768 })
  const dir = project.getState().filePath.replace(/[\\/][^\\/]+$/, '')
  const at = (name) => `${dir}/${name}`

  // ── What must never leave ───────────────────────────────────────────
  const SECRETS = ['zarkov', 'plutonio', 'cesio', 'radonio', 'polonio', 'astato', 'francio', 'xenonio', 'quintanilha', 'benedita', 'xangri']
  const folded = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  /** The secrets that can be read in a text, also when broken by spaces or hyphens. */
  const leaks = (s) => {
    const a = folded(s)
    const b = a.replace(/[\s\u00ad-]+/g, '')
    return SECRETS.filter((w) => a.includes(w) || b.includes(w))
  }

  // ── Reading back what was written ───────────────────────────────────
  // Reading it is the check: the app only says whether project files are there.
  const exists = async (path) => { try { return (await bytesOf(path)).length > 0 } catch { return false } }
  const bytesOf = async (path) => {
    await t.call('automation_grant', { path })
    return new Uint8Array(await window.api.readPdfFile(path))
  }
  const utf8 = (bytes) => new TextDecoder().decode(bytes)
  const pdfText = async (bytes) => {
    const pdfjs = await loadPdfjs()
    const doc = await pdfjs.getDocument(pdfParams(bytes.slice())).promise
    const meta = await doc.getMetadata()
    const parts = [JSON.stringify(meta.info ?? {}), meta.metadata ? JSON.stringify([...meta.metadata]) : '']
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      parts.push((await page.getTextContent()).items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join(''))
      for (const a of await page.getAnnotations()) parts.push(a.url ?? '', a.contentsObj?.str ?? '')
    }
    const pages = doc.numPages
    void doc.destroy()
    return { text: parts.join('\n'), pages }
  }
  /** Every part of a zip (xlsx, docx), as text. */
  const zipText = async (bytes) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let end = bytes.length - 22
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
    let at = view.getUint32(end + 16, true)
    const out = []
    for (let i = 0; i < view.getUint16(end + 10, true); i++) {
      const method = view.getUint16(at + 10, true)
      const size = view.getUint32(at + 20, true)
      const nameLength = view.getUint16(at + 28, true)
      const local = view.getUint32(at + 42, true)
      out.push(utf8(bytes.subarray(at + 46, at + 46 + nameLength)))
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      const data = bytes.subarray(from, from + size)
      const xml = method === 0 ? utf8(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
      // With and without tags: a word split over runs is still a word.
      out.push(xml, xml.replace(/<[^>]*>/g, ''))
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    }
    return out.join('\n')
  }
  const read = async (path) => {
    const bytes = await bytesOf(path)
    if (/\.pdf$/i.test(path)) return (await pdfText(bytes)).text
    if (/\.(xlsx|docx|qdc)$/i.test(path) && bytes[0] === 0x50 && bytes[1] === 0x4b) return zipText(bytes)
    return utf8(bytes)
  }
  /** The file is there, and neither it nor its name says a secret. */
  const clean = async (label, path) => {
    t.log(`AT ${Math.round(performance.now() / 1000)}s ${label}`)
    if (!path || !(await t.until(() => exists(path), 60000, 300))) return t.check(`${label}: the file is written`, false, String(path))
    await t.sleep(400)
    const content = await read(path)
    const found = [...new Set([...leaks(content), ...leaks(path.replace(/^.*[\\/]/, ''))])]
    const where = found.map((w) => `${w}: …${content.slice(Math.max(0, folded(content).indexOf(w) - 60), folded(content).indexOf(w) + 40).replace(/\s+/g, ' ')}…`)
    t.check(`${label}: nothing hidden in ${path.replace(/^.*[\\/]/, '')}`, found.length === 0 && content.length > 20, where.join(' | ').slice(0, 500) || `${content.length} chars`)
    return content
  }

  // ── The export question ─────────────────────────────────────────────
  const ask = () => shown('[role="dialog"]').find((d) => d.getAttribute('aria-label') === tr('labiia.redaction.ask.title'))
  const questions = []
  const answer = async (masked, label) => {
    const d = await t.until(ask, 15000)
    if (!d) return t.check(`${label}: the question is asked`, false)
    questions.push(label)
    const box = d.querySelector('input[type="checkbox"]')
    if (box.checked !== masked) box.click()
    await t.sleep(150)
    d.querySelector('button[type="submit"]').click()
    await t.sleep(200)
    return true
  }

  // Each export goes to a file of its own.
  let seq = 0
  const written = {}
  const real = {
    pdf: window.api.exportPdf, csv: window.api.exportCsv, svg: window.api.exportSvg,
    table: window.api.labiiaExportTable, corpus: window.api.labiiaExportCorpus, document: window.api.labiiaExportDocument,
    qdc: window.api.exportCodebook
  }
  const note = (kind, path) => { (written[kind] ??= []).push(path); return path }
  const numbered = (name) => `${++seq}-${name}`
  window.api.exportPdf = async (html, name, ...rest) => note('pdf', await real.pdf(html, numbered(name), ...rest))
  window.api.exportCsv = async (content, name) => note('csv', await real.csv(content, numbered(name)))
  window.api.exportSvg = async (content, name) => note('svg', await real.svg(content, numbered(name)))
  window.api.labiiaExportTable = async (request) => {
    const out = await real.table({ ...request, defaultName: numbered(request.defaultName) })
    note('table', out?.path)
    return out
  }
  window.api.labiiaExportCorpus = async (content, name) => note('corpus', await real.corpus(content, numbered(name)))
  window.api.labiiaExportDocument = async (content, name, format) => note('document', await real.document(content, numbered(name), format))
  const last = async (kind, before, ms = 60000) => (await t.until(() => (written[kind]?.length ?? 0) > before && written[kind].at(-1), ms)) || null
  const count = (kind) => written[kind]?.length ?? 0

  const messages = []
  window.api.showMessage = async (m) => { messages.push(String(m)) }
  let copied = ''
  navigator.clipboard.writeText = async (s) => { copied = String(s) }

  // ── The material ────────────────────────────────────────────────────
  const addCode = (name, colour, parent) => codes.getState().addCode(name, colour, parent)
  const sensitive = addCode('Reservado', '#aa3344')
  const sub = addCode('Saude', '#cc6677', sensitive)
  const routine = addCode('Rotina', '#3366aa')

  const cp = (s) => Array.from(s).length
  /** Codes `phrase` (spaces stand for any run of white space) where it is in `content`. */
  const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const code = (guid, content, phrase, codeGuid, cell) => {
    // Letters drawn apart from each other may come out of a PDF with spaces between them.
    const found = new RegExp(phrase.split(' ').map((w) => escape(w)).join('\\s+'), 'u').exec(content)
      ?? new RegExp(Array.from(phrase.replace(/ /g, '')).map(escape).join('\\s*'), 'u').exec(content)
    if (!found) return t.check(`"${phrase}" is in the text`, false)
    const start = cp(content.slice(0, found.index))
    const sel = docs.getState().addSelection(guid, start, start + cp(found[0]), found[0], undefined, cell)
    docs.getState().addCodingToSelection(guid, sel, codeGuid)
    return sel
  }

  const talk = 'Benedita Quintanilha chegou na Vila Xangri em março.\n' +
    'O laudo falava em zarkov e ninguém\n' +
    'da casa quis dizer mais nada sobre isso.\n' +
    'Hoje tomo plutonio toda noite antes de dormir.\n' +
    'A rotina do trabalho segue igual, sem novidade alguma.'
  const talkName = 'Entrevista Benedita Quintanilha.txt'
  const talkGuid = docs.getState().addSource(talkName, talk, 'text')
  code(talkGuid, talk, 'O laudo falava em zarkov e ninguém da casa quis dizer mais nada sobre isso.', sensitive)
  code(talkGuid, talk, 'tomo plutonio toda noite', sub)
  code(talkGuid, talk, 'Hoje tomo plutonio toda noite antes de dormir.', routine)
  code(talkGuid, talk, 'A rotina do trabalho segue igual', routine)
  code(talkGuid, talk, 'Benedita Quintanilha chegou na Vila Xangri', routine)

  const answerText = 'Guardo o segredo do astato desde cedo, disse Benedita Quintanilha.'
  const surveyName = 'Pesquisa da Vila Xangri'
  const csv = `RespondentID,Como foi?\n,Open-Ended Response\n1,"${answerText}"\n2,A feira da praca segue igual.\n`
  const survey = parseSurveyCsv(csv, surveyName)
  const surveyGuid = docs.getState().addSource(surveyName, csv, 'survey', { survey, rawCsv: csv })
  const question = survey.questions.find((q) => q.type === 'open-ended')
  const cell = { respondentId: survey.respondents.find((r) => String(r.answers[question.id]) === answerText).id, questionId: question.id }
  code(surveyGuid, answerText, 'segredo do astato desde cedo', sensitive, cell)
  code(surveyGuid, answerText, 'disse Benedita Quintanilha', routine, cell)

  // A PDF, imported as a person imports it.
  const fixture = '__E2E_ROOT__/e2e/fixture/masking.pdf'.replace(/^\/(?=[A-Za-z]:)/, '')
  await t.call('automation_grant', { path: fixture })
  const [file] = await window.api.readTextFiles([fixture])
  t.check('the PDF is imported', !file.error, String(file.error))
  const pdfGuid = docs.getState().addSource(file.name, file.content, 'pdf', file.formatting)
  const pdf = docs.getState().sourceContents[pdfGuid] ?? file.content
  for (const phrase of ['tomo zarkov', 'guardo plutonio', 'usei cesio', 'tenho radonio', 'xenonio bem longe']) code(pdfGuid, pdf, phrase, sensitive)
  code(pdfGuid, pdf, 'o laudo apontou polonio no sangue e ninguem da casa quis falar do astato que veio depois, nem do francio guardado', sensitive)
  code(pdfGuid, pdf, 'O resto do texto nao tem nada reservado', routine)
  code(pdfGuid, pdf, 'Na praca do bairro eu conheci a Benedita', routine)

  // A transcript of a recording.
  const speech = 'Ana: eu vi o zarkov de perto.\nBia: a Benedita Quintanilha contou.\nAna: depois fomos embora para casa.'
  const speechGuid = docs.getState().addSource('Conversa Vila Xangri.mp3', speech, 'audio', { lineTimes: { 0: 0, 1: 4, 2: 9 }, duration: 12 })
  code(speechGuid, speech, 'eu vi o zarkov de perto', sensitive)

  // Memos and notes that quote what is sensitive, over several paragraphs and
  // in the middle of formatting.
  const quote = 'O laudo falava em zarkov e ninguém\n\nda casa quis dizer mais nada sobre isso.'
  memos.getState().addMemo('project', 'Nota sobre Benedita Quintanilha', { content: `Citei assim:\n\n> ${quote.replace(/\n\n/g, '\n>\n> ')}\n\nE também "Guardo o **segredo** do astato desde cedo".` })
  memos.getState().addMemo('code', 'Sobre a rotina', { codeGuid: routine, content: 'Na fala: tomo **plutonio** toda noite.' })
  logbook.getState().addEntry('Visita à Vila Xangri', `- ${quote.replace(/\n\n/g, '\n- ')}`)
  codes.getState().updateCode?.(routine, { description: 'Como em "tomo plutonio toda noite", dito por Benedita Quintanilha.' })

  await t.sleep(1500)
  project.getState().setProjectName?.('Estudo Benedita Quintanilha')

  // ── Nothing marked: nothing is asked ────────────────────────────────
  const freqTab = tabIds.makeAnalysisTabId('code-frequencies', 'e2e-mask')
  tabs.getState().add(freqTab, { toolType: 'code-frequencies', title: 'Code Frequencies', config: { codeGuids: [sensitive, routine] }, poppedOut: false })
  const exportFrequencies = async () => {
    docs.getState().openToolTab(freqTab)
    const b = await t.until(() => shown('button').find((x) => text(x) === tr('analysis.exportCsv')), 8000)
    const before = count('csv')
    if (!b) return null
    t.press(b)
    await t.sleep(500)
    return { before }
  }
  let run = await exportFrequencies()
  t.check('with nothing marked, a table is written without asking', !!run && !ask() && !!(await last('csv', run.before, 10000)))
  const plainFile = written.csv?.at(-1)
  const plain = plainFile ? await read(plainFile) : ''
  {
    const before = count('pdf')
    const { exportDocumentPdf } = await t.module('utils/coded-pdf/export-coded-pdf')
    const done = exportDocumentPdf(docs.getState().sources.find((s) => s.guid === talkGuid), talk, true)
    await t.sleep(1500)
    t.check('with nothing marked, a coded PDF is written without asking', !ask() && !!(await done) && count('pdf') === before + 1)
  }

  // ── Marking, as a person does ───────────────────────────────────────
  const codeRow = (name) => shown('[role="treeitem"][aria-level]').find((e) => text(e).startsWith(name))
  const codeMenu = async (name) => {
    const row = codeRow(name)
    const box = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: box.left + 60, clientY: box.top + 8 }))
    return t.until(() => shown('[role="menuitemcheckbox"]').find((e) => text(e).startsWith(tr('labiia.redaction.code.item')) || text(e) === tr('labiia.redaction.code.inherited')), 3000)
  }
  t.press((await codeMenu('Reservado')))
  t.check('the code menu marks a code as sensitive', !!(await t.until(() => state.getState().data.redaction.sensitiveCodeGuids.includes(sensitive), 3000)))
  await t.sleep(300)
  const inherited = await codeMenu('Saude')
  t.check('a subcode shows it is hidden because of the code above it', inherited?.getAttribute('aria-checked') === 'true' && inherited.getAttribute('aria-disabled') === 'true' && text(inherited) === tr('labiia.redaction.code.inherited'), text(inherited))
  await shot('masking-code-menu')
  key(document.body, 'Escape')
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  await t.sleep(300)
  t.check('the code panel marks both', shown('[role="treeitem"] [role="img"][aria-label]').length >= 2)

  const start = shown('.start-button')[0]
  t.press(start)
  const entry = await t.until(() => shown('.start-menu-action').find((b) => text(b).startsWith(tr('labiia.redaction.screen.title'))), 3000)
  t.press(entry)
  const screen = () => shown('[role="dialog"]').find((d) => d.getAttribute('aria-label') === tr('labiia.redaction.screen.title'))
  t.check('Start → Masking opens its screen', !!(await t.until(screen, 3000)))
  t.check('it lists the marked code', text(screen()).includes('Reservado') && !text(screen()).includes('Reservado › Saude'))
  t.check('the keyboard is on the screen', screen().contains(document.activeElement))
  const addTerm = async (term, substitute) => {
    const form = screen().querySelector('form')
    const [a, b] = form.querySelectorAll('input[type="text"]')
    set(a, term)
    set(b, substitute)
    await t.sleep(150)
    form.querySelector('button[type="submit"]').click()
    await t.sleep(300)
  }
  await addTerm('Benedita Quintanilha', 'Pessoa 1')
  await addTerm('Vila Xangri', '')
  t.check('two terms, with what each occurs', state.getState().data.redaction.terms.length === 2, JSON.stringify(state.getState().data.redaction.terms))
  const rows = all('tbody tr', screen()).filter((r) => r.querySelector('input[type="text"]'))
  t.check('each term says how often it is found', rows.every((r) => Number(r.querySelectorAll('td.num')[0]?.textContent) > 0), rows.map((r) => r.querySelectorAll('td.num')[0]?.textContent).join())
  await addTerm('Vila', 'a Vila de antes')
  t.check('a substitute that brings the term back is refused', state.getState().data.redaction.terms.length === 2 && !!screen().querySelector('[role="alert"]'))
  await shot('masking-screen')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('masking-screen-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  const closing = screen().querySelector('.modal-actions button:last-of-type')
  closing.focus()
  key(closing, 'Tab')
  t.check('Tab past the last button stays in the window', screen().contains(document.activeElement) && document.activeElement !== closing, document.activeElement?.outerHTML.slice(0, 120))
  key(screen(), 'Escape')
  t.check('Escape closes it', !!(await t.until(() => !screen(), 3000)))
  await t.sleep(300)
  t.check('and the keyboard goes back to Start', document.activeElement === start, document.activeElement?.outerHTML.slice(0, 120))

  // ── Marked: the same exports, hidden ────────────────────────────────
  run = await exportFrequencies()
  await t.until(ask, 8000)
  await shot('masking-question')
  t.check('a working export is asked about, unmasked by default', ask()?.querySelector('input').checked === false)
  await answer(false, 'frequencies, whole')
  const whole = await last('csv', run.before)
  t.check('unmasked, it is as before', whole && (await read(whole)) === plain)
  run = await exportFrequencies()
  await answer(true, 'frequencies')
  await clean('code frequencies CSV', await last('csv', run.before))

  // Report.
  const { exportReportPdf } = await t.module('components/Analysis/report-export')
  queries.getState().setComplexQuery({ documentFilter: {}, codeCondition: { type: 'code', codeGuid: routine } })
  await t.until(() => { const s = queries.getState(); return s.isActive && !s.isLoading }, 20000)
  queries.getState().saveCurrentQuery('Rotina de Benedita Quintanilha')
  const saved = queries.getState().savedQueries.find((q) => q.name === 'Rotina de Benedita Quintanilha')
  const projectMemo = memos.getState().memos.find((m) => m.type === 'project' && m.title.startsWith('Nota'))
  const items = [
    { id: 'a', kind: 'section', title: 'Caso da Vila Xangri' },
    { id: 'b', kind: 'text', content: `**Benedita** Quintanilha.\n\n> ${quote.replace(/\n\n/g, '\n>\n> ')}` },
    { id: 'c', kind: 'query', refGuid: saved.guid },
    { id: 'd', kind: 'memo', refGuid: projectMemo.guid },
    { id: 'e', kind: 'document', refGuid: talkGuid },
    { id: 'f', kind: 'document', refGuid: pdfGuid },
    { id: 'g', kind: 'document', refGuid: speechGuid },
    { id: 'h', kind: 'survey-cell', surveyGuid, ...cell },
    { id: 'i', kind: 'survey-question', surveyGuid, questionId: question.id }
  ]
  let before = count('pdf')
  let going = exportReportPdf('Relatório sobre Benedita Quintanilha', items)
  await t.until(ask, 15000)
  t.check('a report is offered masked', ask()?.querySelector('input').checked === true)
  await answer(true, 'report')
  await going
  await clean('report PDF', await last('pdf', before))

  // Coded PDFs.
  const { exportDocumentPdf } = await t.module('utils/coded-pdf/export-coded-pdf')
  const source = (guid) => docs.getState().sources.find((s) => s.guid === guid)
  for (const [label, guid, content, withCodes] of [
    ['coded PDF of a text', talkGuid, talk, true],
    ['plain PDF of a text', talkGuid, talk, false],
    ['coded PDF of a PDF', pdfGuid, pdf, true],
    ['coded PDF of a survey', surveyGuid, csv, true],
    ['coded PDF of a transcript', speechGuid, speech, true]
  ]) {
    before = count('pdf')
    going = exportDocumentPdf(source(guid), content, withCodes)
    await answer(true, label)
    await going
    await clean(label, await last('pdf', before))
  }
  t.check('the masked PDF of the PDF is kept for the page check', !!written.pdf?.find((p) => /masking/.test(p)))

  // The transcript's own exports: files it hands to the browser.
  const downloads = []
  const realClick = HTMLAnchorElement.prototype.click
  const realUrl = URL.createObjectURL
  let blob = null
  URL.createObjectURL = (b) => { blob = b; return realUrl(b) }
  HTMLAnchorElement.prototype.click = function () { if (this.download) downloads.push({ name: this.download, blob }); else realClick.call(this) }
  docs.getState().viewDocument(speechGuid)
  const openExports = () => shown('button[data-export-menu]')[0]
  await t.until(openExports, 8000)
  for (const label of ['transcript.exportTxt', 'transcript.exportMarkdown']) {
    if (!openExports()) break
    t.press(openExports())
    const option = await t.until(() => shown('[role="menuitem"], .context-menu-item, .ribbon-menu-item').find((e) => text(e) === tr(label)), 3000)
    if (!t.check(`the transcript offers "${tr(label)}"`, !!option, shown('[role="menuitem"], .context-menu-item, .ribbon-menu-item').map(text).join(' | '))) continue
    const had = downloads.length
    t.press(option)
    await answer(true, `transcript ${tr(label)}`)
    const file = await t.until(() => downloads.length > had && downloads.at(-1), 5000)
    const found = file ? [...leaks(await file.blob.text()), ...leaks(file.name)] : ['no file']
    t.check(`transcript export is masked (${file?.name})`, found.length === 0, found.join())
  }
  t.check('the transcript was exported', downloads.length > 0, String(downloads.length))
  HTMLAnchorElement.prototype.click = realClick
  URL.createObjectURL = realUrl

  // Survey summary, from the survey's view.
  docs.getState().viewDocument(surveyGuid)
  await t.sleep(1200)
  const menu = await t.until(openExports, 8000)
  if (menu) t.press(menu)
  const summary = menu && await t.until(() => shown('.context-menu-item').find((e) => e.title === tr('survey.exportSummaryTitle')), 3000)
  if (t.check('the survey offers its summary', !!summary, shown('.context-menu-item').map(text).join(' | '))) {
    before = count('pdf')
    t.press(summary)
    await answer(true, 'survey summary')
    await clean('survey summary PDF', await last('pdf', before))
  }

  // Codebook for another program.
  // ── The other windows ───────────────────────────────────────────────
  const other = await t.module('app/other-windows')
  const inWindow = async (label, buttonTitle, expected, what) => {
    const script = `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const log = (m) => window.__TAURI_INTERNALS__.invoke('automation_log', { message: m })
      const until = async (f) => { for (let i = 0; i < 150; i++) { const v = f(); if (v) return v; await sleep(100) } return null }
      const b = await until(() => [...document.querySelectorAll('button')].find((x) => x.title === ${JSON.stringify(buttonTitle)} && !x.disabled))
      if (!b) return log('CHECK FAIL ${what}: no export button')
      b.click()
      const d = await until(() => document.querySelector('[role="dialog"][aria-label=${JSON.stringify(tr('labiia.redaction.ask.title'))}]'))
      if (!d) return log('CHECK FAIL ${what}: the window does not ask')
      const box = d.querySelector('input[type="checkbox"]')
      if (!box.checked) box.click()
      await sleep(200)
      d.querySelector('button[type="submit"]').click()
    })()`
    try {
      await t.call('automation_eval', { label, script })
    } catch (e) {
      return t.check(`${what}: the window opens`, false, String(e))
    }
    await clean(what, at(expected))
  }
  other.sendCodebookData()
  await t.sleep(2500)
  await inWindow('codebook', tr('codebook.exportPdfTitle'), `${tr('codebook.title')}.pdf`, 'codebook PDF')
  window.api.openMemosWindow(other.memosWindowData())
  await t.sleep(3000)
  await inWindow('memos', tr('memos.exportAllTitle'), `${tr('memos.windowTitle')}.pdf`, 'memos PDF')
  window.api.openLogbookWindow({ entries: logbook.getState().entries, theme: 'windows' })
  await t.sleep(3000)
  await inWindow('logbook', tr('logbook.exportPdfTitle'), `${tr('logbook.title')}.pdf`, 'logbook PDF')

  // ── Query results ───────────────────────────────────────────────────
  docs.getState().viewDocument(talkGuid)
  queries.getState().setComplexQuery(saved.query)
  await t.until(() => { const s = queries.getState(); return s.isActive && !s.isLoading }, 20000)
  await t.sleep(800)
  const exportPdfButton = await t.until(() => shown('button').find((b) => b.title === tr('results.exportPdfTitle')), 8000)
  before = count('pdf')
  t.press(exportPdfButton)
  await answer(true, 'query results PDF')
  await clean('query results PDF', await last('pdf', before))

  t.press(button(tr('labiia.tables.viewTable')))
  const grid = () => shown('[role="grid"]').find((g) => g.closest('.labiia-table-host'))
  t.check('the results show as a table', !!(await t.until(grid, 5000)))
  for (const label of ['Excel (.xlsx)', 'Word (.docx)', 'CSV (.csv)']) {
    t.press(shown('.labiia-results-export button')[0])
    const item = await t.until(() => shown('[role="menuitem"]').find((b) => b.textContent.includes(label)), 3000)
    before = count('table')
    t.press(item)
    await answer(true, `table ${label}`)
    await clean(`table ${label}`, await last('table', before))
  }
  grid().focus()
  key(grid(), 'a', { code: 'KeyA', ctrlKey: true })
  await t.sleep(300)
  copied = ''
  const clip = new DataTransfer()
  grid().dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: clip }))
  if (await answer(true, 'copying rows')) {
    await t.until(() => copied, 5000)
    t.check('many rows are copied with what is marked hidden', copied.length > 20 && leaks(copied).length === 0, `${leaks(copied).join()} ${copied.slice(0, 200)}`)
  }
  t.press(button(tr('labiia.tables.viewList')))

  // ── Word frequencies, a figure and its table ────────────────────────
  const wordsTab = tabIds.makeAnalysisTabId('word-frequencies', 'e2e-mask')
  tabs.getState().add(wordsTab, { toolType: 'word-frequencies', title: 'Word Frequencies', config: {}, poppedOut: false })
  docs.getState().openToolTab(wordsTab)
  await t.sleep(4000)
  for (const [kind, label] of [['csv', 'analysis.exportCsv'], ['svg', 'analysis.exportSvg']]) {
    const b = await t.until(() => shown('button').find((x) => text(x) === tr(label) && !x.disabled), 8000)
    if (!t.check(`word frequencies offers ${kind}`, !!b)) continue
    before = count(kind)
    t.press(b)
    await answer(true, `words ${kind}`)
    await clean(`word frequencies ${kind}`, await last(kind, before))
  }

  // ── The corpus ──────────────────────────────────────────────────────
  t.press(shown('.ribbon-tab').find((b) => text(b) === tr('labiia.ribbon.tabLexical')))
  const cloud = await t.until(() => shown('.ribbon-btn').find((b) => text(b.querySelector('.ribbon-label')) === tr('labiia.lexical.wordCloud')), 3000)
  if (t.check('the word cloud is offered', !!cloud, shown('.ribbon-label').map(text).join(' | '))) {
    t.press(cloud)
    const corpusButton = await t.until(() => shown('.lex-export').find((b) => !b.disabled), 15000)
    before = count('corpus')
    t.press(corpusButton)
    await answer(true, 'corpus')
    await clean('corpus', await last('corpus', before))
  }

  // ── The transparency report ─────────────────────────────────────────
  t.press(shown('.ribbon-tab').find((b) => text(b) === tr('labiia.ribbon.tabAnalyses')))
  const transparency = await t.until(() => shown('.ribbon-btn').find((b) => text(b.querySelector('.ribbon-label')) === tr('labiia.transparency.ribbon')), 3000)
  if (t.check('the ribbon offers the transparency report', !!transparency)) t.press(transparency)
  const report = () => shown('[role="dialog"]').find((d) => d.getAttribute('aria-label') === tr('labiia.transparency.title') || text(d.querySelector('h2')) === tr('labiia.transparency.title'))
  if (t.check('the transparency report opens', !!(await t.until(report, 5000)))) {
    const boxes = all('input[type="checkbox"]', report())
    for (const box of boxes) if (!box.checked && !box.disabled) box.click()
    const hideNames = () => boxes.map((b) => text(b.closest('label')))
    t.log('transparency choices: ' + hideNames().join(' | '))
    await t.sleep(600)
    await shot('masking-transparency')
    for (const [label, name] of [['labiia.transparency.saveReport', 'transparency report'], ['labiia.transparency.saveAnnotations', 'annotations']]) {
      const save = button(tr(label), report())
      before = count('document')
      t.press(save)
      await clean(name, await last('document', before))
      await t.sleep(500)
    }
    key(report(), 'Escape')
  }

  // ── The history, saved as a table ───────────────────────────────────
  const { exportHistoryCsv } = await t.module('labiia/code-history-export')
  const { useHistoryState } = await t.module('labiia/code-history-model')
  before = count('csv')
  going = exportHistoryCsv(useHistoryState.getState().history, project.getState().projectName)
  await answer(true, 'history')
  await going
  await clean('code history CSV', await last('csv', before))

  t.log('questions: ' + questions.length)
  t.log('messages: ' + messages.join(' | ').slice(0, 600))
  t.log('EXPORTS ' + dir)
}
