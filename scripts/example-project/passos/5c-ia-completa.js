// As duas análises completas, de conteúdo e temática, com todos os textos
// codificados do projeto, pelas mesmas funções do botão Executar. Se o limite da
// conta acabar ou a janela fechar, repetir o passo retoma de onde parou.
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
  const modelFor = (model) => ({ service: 'claude-code', model, effort: 'max' })
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod)
  const docs = (s) => s.split(' ').map((x) => guidDe[x])
  const comum = { source: 'documents', codes: [], includeSubcodes: true, anonymize: false }
  const todos = D.fontes.map((f) => guidDe[f.id])
  const LISTA = [
    ['ac', 'conteúdo, corpus inteiro', { ...comum, question: 'Como moradores vivem e lembram os desastres do clima, e como o poder público responde?', mode: 'project', documents: todos, categoryCodes: D.livro.flatMap((c) => c.codigos.map((x) => k[x.id])), multilabel: true, main: modelFor('haiku') }],
    ['atr', 'temática, corpus inteiro', { ...comum, question: 'Que sentidos moradores, movimentos, gestores e técnicos dão a viver com o risco de desastre, e a quem atribuem a responsabilidade?', documents: todos, depth: 'aprofundada', context: 'Audiências públicas da Câmara dos Deputados (2022 a 2026), rodas de memória com moradores de M’Boi Mirim (São Paulo), entrevistas com integrantes de comissões de câmaras municipais do interior paulista, três relatórios e textos menores sobre Armero (Colômbia), Uganda e Malaui. Audiência é fala pública, feita para convencer e ficar registrada; roda e entrevista seguem um roteiro. Nomes de participantes anônimos foram trocados por marcas.', main: modelFor('haiku') }]
  ].filter(([, n]) => !window.__ABRIR || new RegExp(window.__ABRIR).test(n))
  watchAiRuns()
  if (window.__SO_ESTIMAR) {
    const { estimateAtr } = await t.module('labiia/ai/atr-run')
    const { atrOutgoing } = await t.module('labiia/ai/outgoing')
    for (const [tipo, nome, s] of LISTA) if (tipo === 'atr') {
      const { corpus } = atrOutgoing(analysisData(), s, 'pt', projectMasker())
      t.log(`ESTIMATIVA ${nome}: ${JSON.stringify(estimateAtr(s, corpus))}`)
    } else {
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
