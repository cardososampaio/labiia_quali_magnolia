// Fecho: o relatório de transparência sai com o que é sensível coberto, e o
// projeto deixa de constar como "em uso", para abrir sem aviso em qualquer lugar.
async function spec(t) {
  const X = await lerJson('montagem/textos.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const { projectReportData } = await t.module('labiia/transparency/collect')
  const { buildReport } = await t.module('labiia/transparency/model')
  const { saveReport } = await t.module('labiia/transparency/export')
  const { localSnapshot } = await import(`${location.origin}/labiia/redaction/ask.tsx`)
  const { OutputMask } = await t.module('labiia/redaction/output')
  const { projectMasker } = await t.module('labiia/redaction/index')
  const { analyticCodes, analyticSources } = await t.module('labiia/system-codes/index')
  const codes = new Set()
  const junta = (lista) => lista.forEach((c) => { codes.add(c.guid); junta(c.children ?? []) })
  junta(analyticCodes(cod.getState().codes))
  const documents = new Set(analyticSources(doc.getState().sources, cod.getState().codes).filter((s) => s.sourceType !== 'note').map((s) => s.guid))
  const foto = await localSnapshot()
  const mascara = foto ? new OutputMask(foto) : projectMasker()
  const modelo = buildReport(projectReportData(), { documents, codes, excerptsOnly: true, blocks: { memos: true, cases: true, ai: true, history: true }, hideAuthors: false }, mascara)
  t.log(`RELATÓRIO ${JSON.stringify(modelo.stats)}`)
  for (const f of ['html', 'jsonld']) t.check(`relatório de transparência em ${f}`, !!(await saveReport(modelo, f)))
  const termo = X.sensivel.termos[0].text
  t.check('termo sensível coberto', !JSON.stringify(modelo).includes(termo), termo)
  // As abas abertas são guardadas com o projeto: quem abre o exemplo começa pela leitura que o apresenta.
  const abas = () => doc.getState().openTabs
  for (const aba of [...abas()]) doc.getState().closeToolTab(aba)
  for (const aba of [...abas()]) doc.getState().closeTab(aba)
  const inicio = doc.getState().sources.find((s) => s.formatData?.title === '1 Comece por aqui')
  if (inicio) doc.getState().viewDocument(inicio.guid)
  t.check('começa pelo caderno', !!inicio && abas().length === 1, `${abas().length} abas`)
  await salvar(t)
  const { filePath } = proj.getState()
  const usuario = proj.getState().users.find((u) => u.guid === proj.getState().creatingUserGUID)?.name ?? 'Claude (IA)'
  const r = await window.api.checkInProject(filePath, usuario)
  t.check('projeto liberado', !!r.ok, JSON.stringify(r))
}
