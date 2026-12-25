// O que o projeto explica com palavras: descrição, caderno de abertura, diário
// de bordo, um memo por análise e o relatório. Repetir o passo troca os textos.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const X = await lerJson('montagem/textos.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const bordo = (await t.module('stores/logbook-store')).useLogbookStore
  const citacao = (await t.module('stores/quote-store')).useQuoteStore
  const { generateGuid } = await t.module('utils/guid')
  const { labiiaData } = await t.module('labiia/state/store')
  const { editLabiia } = await t.module('labiia/state/edit')
  const k = codigosPorId(D, cod), guidDe = fontesPorId(doc), achar = localizador(D, guidDe, doc)
  proj.getState().setDescription(X.descricao)

  // O léxico de emoções não pode ser redistribuído: ficam os totais e as figuras, sem a lista de palavras.
  proj.getState().setSavedAnalyses(proj.getState().savedAnalyses.map((a) => (a.toolType !== 'lexical-emotions' || !a.config.result ? a
    : { ...a, config: { ...a.config, result: { ...a.config.result, files: a.config.result.files.filter((f) => !/emotions_words/.test(f.name)) } } })))

  // ---- caderno de abertura
  const CADERNO = 'Comece por aqui'
  const caderno = doc.getState().folders.find((f) => f.kind === 'notebook' && f.name === CADERNO)?.guid ?? doc.getState().addFolder(CADERNO, null, 'notebook')
  for (const [titulo, texto] of X.paginas) {
    const antes = doc.getState().sources.find((s) => s.sourceType === 'note' && s.formatData?.title === titulo)
    const g = antes?.guid ?? doc.getState().addNote(caderno)
    if (!antes) doc.getState().updateNote(g, { title: titulo })
    doc.getState().updateSourceContent(g, texto)
  }

  // ---- diário de bordo
  for (const [titulo, texto] of X.diario) {
    if (/@[A-Z]+@/.test(texto)) continue
    const antes = bordo.getState().entries.find((e) => e.title === titulo)
    if (antes) bordo.getState().updateEntry(antes.guid, titulo, texto)
    else bordo.getState().addEntry(titulo, texto)
  }

  // ---- um memo por análise
  const analises = proj.getState().savedAnalyses, sem = []
  for (const a of analises) {
    const texto = X.memos[a.name]
    if (!texto) { if (a.toolType !== 'reports') sem.push(a.name); continue }
    const antes = memo.getState().memos.find((m) => m.type === 'saved-analysis' && m.analysisGuid === a.guid)
    if (antes) memo.getState().updateMemo({ ...antes, content: texto })
    else memo.getState().addMemo('saved-analysis', `Memo: ${a.name}`, { content: texto, analysisGuid: a.guid })
  }
  t.check('toda análise tem memo', sem.length === 0, sem.join('; '))
  t.check('todo memo tem análise', Object.keys(X.memos).every((n) => analises.some((a) => a.name === n)), Object.keys(X.memos).filter((n) => !analises.some((a) => a.name === n)).join('; '))

  // ---- relatório
  const guidDaCitacao = (id) => {
    const e = D.exemplos[id], a = achar(e.doc, e.p, e.q)
    return citacao.getState().quotes.find((q) => q.sourceGuid === guidDe[e.doc] && q.startPosition === a.start)?.guid
  }
  const faltam = []
  const items = X.relatorio.itens.map((x) => {
    const id = generateGuid()
    if (x.kind === 'quote') { const refGuid = guidDaCitacao(x.codigo); if (!refGuid) faltam.push(x.codigo); return { id, kind: 'quote', refGuid } }
    if (x.kind === 'analysis') { const a = analises.find((y) => y.name === x.nome); if (!a) { faltam.push(x.nome); return null } return { id, kind: 'analysis', refGuid: a.guid, toolType: a.toolType, options: x.options } }
    if (x.kind === 'record-table') { const r = labiiaData().recordTypes.find((y) => y.name === x.tipo); if (!r) { faltam.push(x.tipo); return null } return { id, kind: 'record-table', typeGuid: r.guid, evidence: x.evidence } }
    return { id, ...x }
  }).filter(Boolean)
  t.check('tudo o que o relatório cita existe', faltam.length === 0, faltam.join('; '))
  const resto = proj.getState().savedAnalyses.filter((a) => a.name !== X.relatorio.nome)
  proj.getState().setSavedAnalyses([...resto, { guid: generateGuid(), toolType: 'reports', name: X.relatorio.nome, config: { title: X.relatorio.nome, items }, createdDateTime: new Date().toISOString() }])
  await abrirCada(t, [X.relatorio.nome], 5000)

  // ---- o que não deve sair do projeto sem aviso
  if (X.sensivel) editLabiia((d) => ({ redaction: { ...d.redaction, sensitiveCodeGuids: X.sensivel.codigos.map((c) => k[c]), terms: X.sensivel.termos } }))
  await salvar(t)
}
