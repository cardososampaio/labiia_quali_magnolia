// A análise de conteúdo feita com o livro do projeto vira mais uma codificadora:
// a tela de concordância compara, parágrafo a parágrafo, o que ela respondeu. São duas
// comparações: os seis textos que todas as codificadoras leram e o corpus inteiro.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const M = await t.module('components/Analysis/intercoder/intercoder-model')
  const { openProjectCoder } = await t.module('components/Analysis/intercoder/load-coders')
  const V = await t.module('labiia/agreement/virtual-coders')
  const { generateGuid } = await t.module('utils/guid')
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod)
  const codeGuids = D.livro.flatMap((c) => c.codigos.map((x) => k[x.id]))
  const feitas = []
  for (const [quantos, name] of [[6, 'IA como codificadora: análise de conteúdo e leitura do projeto'], [28, 'IA como codificadora: os 28 textos']]) {
  const ia = await t.until(() => V.offeredCoders().find((c) => c.documents?.length === quantos), 30000)
  t.check(`${quantos} textos: a análise de conteúdo é oferecida como codificadora`, !!ia, V.offeredCoders().map((c) => `${c.label} (${c.documents?.length})`).join(' | '))
  if (!ia) continue
  const todos = V.alignCoders([openProjectCoder(), V.loadOffered(ia)], [ia])
  const docGuids = quantos === 6 ? TEXTOS_COMPARADOS.map((x) => guidDe[x]) : ia.documents
  const docs = M.matchDocuments(todos).filter((d) => docGuids.includes(d.members[todos[0].id]))
  const codes = M.matchCodes(todos).filter((c) => codeGuids.includes(c.members[todos[0].id]))
  t.check('documentos e códigos emparelhados', docs.length === quantos && codes.length === codeGuids.length, `${docs.length} e ${codes.length}`)
  const extents = Object.fromEntries(docs.map((d) => [d.key, M.syncExtents(todos[0], d)]))
  const results = M.computeAgreement({ projects: todos, docs, codes, extents, threshold: 0.5 })
  const nova = {
    guid: generateGuid(), toolType: 'intercoder-agreement', name, createdDateTime: new Date().toISOString(),
    config: {
      paths: [M.OPEN_PROJECT_ID, ia.path], docGuids, codeGuids, measure: 'segments', view: 'pairs', threshold: 0.5,
      snapshot: {
        computedAt: new Date().toISOString(), measure: 'segments', coders: todos.map((c) => ({ label: c.label, fileName: c.fileName })),
        codes: codes.map((c) => ({ key: c.key, name: c.name, path: c.path, color: c.color })), docs: docs.map((d) => ({ key: d.key, name: d.name, sourceType: d.sourceType })), results
      }
    }
  }
  proj.getState().setSavedAnalyses([...proj.getState().savedAnalyses.filter((a) => a.name !== name), nova])
  feitas.push(name)
  const seg = (r) => ({ kappa: r.chars[0] && M.cohensKappa(r.chars[0]), trechos: r.segs[0] })
  t.log(`RESULTADO ${name} ${JSON.stringify({ geral: results.overall, codigos: codes.map((c) => [c.name, seg(results.codeTotals[c.key])]), pulados: results.skippedDocs })}`)
  }
  await abrirCada(t, feitas, 6000)
  await salvar(t)
}
