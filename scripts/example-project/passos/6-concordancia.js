// Concordância entre três codificações feitas por IA em conversas separadas:
// a do projeto e a de duas outras, nos seis textos que todas leram. Depois,
// uma parte das divergências é decidida, cada uma com a justificativa, como
// uma equipe faria. A análise salva mostra como estava antes das decisões.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const abas = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const M = await t.module('components/Analysis/intercoder/intercoder-model')
  const { openProjectCoder, fileCoder } = await t.module('components/Analysis/intercoder/load-coders')
  const { divergencesFor } = await t.module('labiia/agreement/divergences')
  const { applyDecisions } = await t.module('labiia/agreement/apply')
  const { generateGuid } = await t.module('utils/guid')
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod)
  const caminhos = ['B', 'C'].map((x) => `${WORK}/montagem/Codificadora ${x}.qdpx`)
  for (const path of caminhos) await t.call('automation_grant', { path })
  const meu = openProjectCoder()
  const todos = [meu, ...(await Promise.all(caminhos.map((p) => fileCoder(p))))]
  t.log('codificadoras: ' + todos.map((c) => c.label).join(' | '))

  const docGuids = TEXTOS_COMPARADOS.map((x) => guidDe[x])
  const codeGuids = D.livro.flatMap((c) => c.codigos.map((x) => k[x.id]))
  const docs = M.matchDocuments(todos).filter((d) => docGuids.includes(d.members[meu.id]))
  const codes = M.matchCodes(todos).filter((c) => codeGuids.includes(c.members[meu.id]))
  t.check('documentos e códigos emparelhados', docs.length === 6 && codes.length === codeGuids.length, `${docs.length} e ${codes.length}`)
  const extents = Object.fromEntries(docs.map((d) => [d.key, M.syncExtents(meu, d)]))
  const nome = 'Concordância entre codificações de IA'
  const foto = (measure, results) => ({
    computedAt: new Date().toISOString(), measure,
    coders: todos.map((c) => ({ label: c.label, fileName: c.fileName })),
    codes: codes.map((c) => ({ key: c.key, name: c.name, path: c.path, color: c.color })),
    docs: docs.map((d) => ({ key: d.key, name: d.name, sourceType: d.sourceType })), results
  })
  let results
  try { results = M.computeAgreement({ projects: todos, docs, codes, extents, threshold: 0.5 }) } catch (e) { t.check('cálculo', false, String(e?.stack ?? e)); return }
  // Os resultados identificam cada codificadora pelo caminho do arquivo dela.
  for (const [i, x] of ['B', 'C'].entries()) results = JSON.parse(JSON.stringify(results).replaceAll(caminhos[i], `Codificadora ${x}.qdpx`))
  const novas = [['characters', nome], ['segments', `${nome}: por trecho`]].map(([measure, name]) => ({
    guid: generateGuid(), toolType: 'intercoder-agreement', name, createdDateTime: new Date().toISOString(),
    // O caminho guardado é só o nome: quem abre o exemplo vê o resultado, sem os arquivos deste computador.
    config: { paths: [M.OPEN_PROJECT_ID, 'Codificadora B.qdpx', 'Codificadora C.qdpx'], docGuids, codeGuids, measure, view: 'pairs', threshold: 0.5, snapshot: foto(measure, results) }
  }))
  proj.getState().setSavedAnalyses([...(proj.getState().savedAnalyses ?? []).filter((a) => !novas.some((n) => n.name === a.name)), ...novas])
  t.log('RESULTADO ' + JSON.stringify(results.overall ?? results.pairs?.map((p) => p.overall ?? p.pooled) ?? Object.keys(results)).slice(0, 4000))

  // ---- divergências
  const dif = divergencesFor(todos, docs, codes, 'segments', 0.5)
  const nomeDe = Object.fromEntries(D.livro.flatMap((c) => c.codigos.map((x) => [k[x.id], x.id])))
  const texto = (x) => Array.from(doc.getState().sourceContents[x.doc.members[meu.id]] ?? '').slice(x.start, x.end).join('')
  t.log(`divergências: ${dif.length}`)
  const curto = Object.fromEntries(Object.entries(guidDe).map(([a, b]) => [b, a]))
  const ident = (x) => `${curto[x.doc.members[meu.id]]}|${nomeDe[x.code.members[meu.id]]}|${x.start}-${x.end}`
  if (window.__SO_ESTIMAR) {
    for (const x of dif) t.log('DIV ' + JSON.stringify({ id: ident(x), quem: x.byCoder.map((l) => (l?.length ?? 0)), t: texto(x).slice(0, 420) }))
    return
  }
  const decisoes = await lerJson('codif/ind/decisoes.json')
  const decididas = decisoes.flatMap((d) => { const divergence = dif.find((x) => ident(x) === d.id); return divergence ? [{ divergence, choice: d.escolha, justification: d.porque }] : [] })
  t.check('toda decisão tem a sua divergência', decididas.length === decisoes.length, `${decididas.length} de ${decisoes.length}`)
  const feito = applyDecisions(decididas, todos, meu, false)
  t.check('decisões aplicadas', feito?.applied.length === decididas.length, JSON.stringify(feito))
  await abrirCada(t, novas.map((n) => n.name), 6000)
  await salvar(t)
}
