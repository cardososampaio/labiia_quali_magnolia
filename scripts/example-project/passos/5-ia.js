// As análises feitas por IA com o Claude Code desta conta, uma por vez, pelas
// mesmas funções do botão Executar. Se o limite da conta acabar ou a janela
// fechar, repetir o passo retoma a análise de onde ela parou.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const { startRun, analysisData, acExtraCalls } = await t.module('labiia/ai/start-run')
  const { runAction, refreshAiRuns, watchAiRuns } = await t.module('labiia/ai/ai-runs-store')
  const { aiFor } = await t.module('labiia/ai/ai-project-state')
  const { acOutgoing } = await t.module('labiia/ai/outgoing')
  const { withParagraphs } = await t.module('labiia/ai/document-paragraphs')
  const { estimateAc } = await t.module('labiia/ai/ac-units')
  const { projectMasker } = await t.module('labiia/redaction/index')
  const modelFor = (model) => ({ service: 'claude-code', model, effort: 'medium' })
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod)
  const docs = (s) => s.split(' ').map((x) => guidDe[x])
  const comum = { source: 'documents', codes: [], includeSubcodes: true, anonymize: false }
  const LISTA = [
    ['ac', 'livro do projeto', { ...comum, question: 'Como moradores de periferias vivem e lembram as enchentes, e como o poder público responde?', mode: 'project', documents: docs('A5 B2 B5 C2 C4 F5'), categoryCodes: D.livro.flatMap((c) => c.codigos.map((x) => k[x.id])), multilabel: true, main: modelFor('sonnet') }],
    ['ac', 'categorias da IA', { ...comum, question: 'O que moradores de M’Boi Mirim contam sobre as enchentes, e o que fazem diante delas?', mode: 'ai', documents: docs('B1 B2 B3 B4 B5'), categoryCodes: [], multilabel: true, main: modelFor('sonnet') }],
    ['atr', 'temática reflexiva', { ...comum, question: 'Como moradores de M’Boi Mirim lembram as enchentes e dão sentido a viver com o risco?', documents: docs('B1 B2 B3 B4 B5'), depth: 'essencial', context: 'Rodas de memória com moradores do distrito de M’Boi Mirim, na zona sul de São Paulo, em que se conversou sobre enchentes de várias décadas. Os nomes foram trocados por “Participante” e um número.', main: modelFor('opus') }]
  ]
  watchAiRuns()
  if (window.__SO_ESTIMAR) {
    for (const [tipo, nome, s] of LISTA) if (tipo === 'ac') {
      const { units, categories } = acOutgoing(await withParagraphs(analysisData(), s.documents), s, projectMasker())
      t.log(`ESTIMATIVA ${nome}: ${JSON.stringify(estimateAc(units))} ${JSON.stringify(acExtraCalls(s, units, categories))}`)
    }
    return
  }
  const lista = async () => { const ai = aiFor(proj.getState()); return ai ? window.api.ai.runList(ai.projectId) : [] }
  const doProjeto = (tipo, s) => aiFor(proj.getState())?.analyses.find((a) => a.kind === tipo && a.question === s.question)
  for (const [tipo, nome, s] of LISTA) {
    let a = doProjeto(tipo, s)
    let r = a && (await lista()).find((x) => x.id === a.id)
    if (r?.status === 'done') { t.log(`já pronta: ${nome}`); continue }
    if (a && r) { t.log(`retomando ${nome} (${r.status})`); await runAction('resume', a.id) } else { t.log(`começando ${nome}`); await startRun(tipo, s); a = doProjeto(tipo, s); await salvar(t) }
    let dito = ''
    for (;;) {
      await t.sleep(15000)
      r = (await lista()).find((x) => x.id === a.id)
      const agora = JSON.stringify(r)
      if (agora !== dito) { t.log(`ANDAMENTO ${nome} ${agora.slice(0, 500)}`); dito = agora }
      if (r && r.status !== 'running') break
    }
    t.check(`${nome}: terminou`, r.status === 'done', r.status)
    await refreshAiRuns()
    await salvar(t)
    if (r.status !== 'done') return
  }
}
