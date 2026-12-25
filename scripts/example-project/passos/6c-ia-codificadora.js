// A análise de conteúdo feita com o livro do projeto vira mais uma codificadora:
// a tela de concordância compara, parágrafo a parágrafo, o que ela respondeu.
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
  const ia = await t.until(() => V.offeredCoders()[0], 20000)
  t.check('a análise de conteúdo é oferecida como codificadora', !!ia, V.offeredCoders().map((c) => c.label).join(' | '))
  if (!ia) return
  const todos = V.alignCoders([openProjectCoder(), V.loadOffered(ia)], [ia])
  const docGuids = TEXTOS_COMPARADOS.map((x) => guidDe[x]), codeGuids = D.livro.flatMap((c) => c.codigos.map((x) => k[x.id]))
  const docs = M.matchDocuments(todos).filter((d) => docGuids.includes(d.members[todos[0].id]))
  const codes = M.matchCodes(todos).filter((c) => codeGuids.includes(c.members[todos[0].id]))
  t.check('documentos e códigos emparelhados', docs.length === 6 && codes.length === codeGuids.length, `${docs.length} e ${codes.length}`)
  const extents = Object.fromEntries(docs.map((d) => [d.key, M.syncExtents(todos[0], d)]))
  const results = M.computeAgreement({ projects: todos, docs, codes, extents, threshold: 0.5 })
  const name = 'IA como codificadora: análise de conteúdo e leitura do projeto'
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
  await abrirCada(t, [name], 6000)
  await salvar(t)
}
