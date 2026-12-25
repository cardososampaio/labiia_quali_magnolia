// O que faltava para cada recurso do programa ter um exemplo no projeto: lugar
// dos documentos, atributos de todos os tipos, memos de trecho, consulta e
// planilha, relações com casos e atributos e dois mapas.
// Repetir o passo não duplica nada.
async function spec(t) {
  await assumir(t)
  const D = await lerJson('montagem/dados.json')
  const CLASSES = await lerJson('codif/atrib/A.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const tag = (await t.module('stores/tag-store')).useTagStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const consulta = (await t.module('stores/query-store')).useQueryStore
  const citacao = (await t.module('stores/quote-store')).useQuoteStore
  const { generateGuid } = await t.module('utils/guid')
  const { labiiaData } = await t.module('labiia/state/store')
  const { saveAttribute } = await t.module('labiia/attributes/attribute-grid-actions')
  const { setManyValues } = await t.module('labiia/attributes/subjects')
  const { createLink, createLinkType, existingLink, READY_LINK_TYPES } = await t.module('labiia/links/edit')
  const { bringLinks } = await t.module('labiia/links/map-links')
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod), achar = localizador(D, guidDe, doc)
  const fontes = () => doc.getState().sources
  const ids = Object.keys(guidDe)

  // ---- lugar de cada documento: um ponto, ou uma região quando o texto não diz a cidade
  const ponto = (name, lat, lon) => ({ kind: 'point', name, lat, lon })
  const regiao = (name, bbox) => ({ kind: 'region', name, lat: (bbox[1] + bbox[3]) / 2, lon: (bbox[0] + bbox[2]) / 2, bbox })
  const RS = regiao('Rio Grande do Sul, Brasil', [-57.65, -33.75, -49.69, -27.08])
  const BELEM = ponto('Belém, Pará, Brasil', -1.456, -48.49), RECIFE = ponto('Recife, Pernambuco, Brasil', -8.054, -34.881)
  const KATAKWI = ponto('Katakwi, Uganda', 1.915, 33.95), PELOTAS = ponto('Pelotas, Rio Grande do Sul, Brasil', -31.765, -52.338)
  const LUGAR = {
    A1: ponto('Petrópolis, Rio de Janeiro, Brasil', -22.505, -43.179), A2: ponto('Itaituba, Tapajós, Pará, Brasil', -4.276, -55.983), A3: RECIFE,
    A4: ponto('Jaboatão dos Guararapes, Pernambuco, Brasil', -8.113, -35.015), A5: ponto('Eldorado do Sul, Rio Grande do Sul, Brasil', -30.084, -51.616),
    B: ponto('M’Boi Mirim, São Paulo, Brasil', -23.7, -46.77), C: regiao('Estado de São Paulo, Brasil', [-53.11, -25.31, -44.16, -19.78]),
    D1: RS, D2: RS, D3: BELEM, E1: ponto('Armero, Tolima, Colômbia', 4.966, -74.905), F: KATAKWI, F6: ponto('Zomba, Malaui', -15.386, 35.319),
    G1: ponto('Quelimane, Moçambique', -17.879, 36.888), G2: regiao('Moçambique', [30.2, -26.9, 40.9, -10.4]), G4: RECIFE
  }
  let postos = 0
  for (const id of ids) { const l = LUGAR[id] ?? LUGAR[id[0]]; if (l) { doc.getState().setSourceLocation(guidDe[id], l); postos++ } }
  for (const s of fontes()) {
    if (!/^I\d\d /.test(s.name)) continue
    const l = /Pelotas/.test(s.name) ? PELOTAS : /Região metropolitana/.test(s.name) ? regiao('Região Metropolitana de Porto Alegre, Brasil', [-51.6, -30.3, -50.8, -29.6])
      : /Porto Alegre/.test(s.name) ? ponto('Porto Alegre, Rio Grande do Sul, Brasil', -30.034, -51.23) : /Belém/.test(s.name) ? BELEM : /Rio Branco/.test(s.name) ? ponto('Rio Branco, Acre, Brasil', -9.975, -67.81) : null
    if (l) { doc.getState().setSourceLocation(s.guid, l); postos++ } else t.log(`sem lugar: ${s.name}`)
  }
  t.check('documentos com lugar', postos >= 50, `${postos}`)

  // ---- atributos dos tipos que faltavam
  const atributo = (name, mais) => {
    const antes = tag.getState().categories.find((c) => c.name === name)?.guid
    const r = saveAttribute(antes, { name, type: 'text', many: false, options: [], yes: 'Sim', no: 'Não', description: '', appliesTo: ['document'], ...mais }, 'pt-BR')
    if (!r.guid) t.check(`atributo ${name}`, false, JSON.stringify(r))
    return r.guid
  }
  const porId = (f) => ids.map((id) => [id, f(id)]).filter(([, v]) => v?.length).map(([id, values]) => ({ ref: { kind: 'document', sourceGuid: guidDe[id] }, values }))
  const eventos = {}
  for (const f of D.fichas) if (f.tipo === 'evento' && f.valores['Fenômeno'] && f.valores['Fenômeno'] !== 'Outro') (eventos[f.doc] ??= new Set()).add(f.valores['Fenômeno'])
  const moradores = new Set(Object.entries(D.casos).filter(([, p]) => /^Morador/.test(p)).map(([n]) => n))
  const casoGuid = Object.fromEntries(Object.keys(labiiaData().cases).map((g) => [g, cod.getState().findCode(g)?.name]))
  const falamEm = (id) => new Set(fontes().find((s) => s.guid === guidDe[id]).selections.flatMap((s) => s.codings.map((c) => casoGuid[c.codeGuid]).filter(Boolean)))
  const NOVOS = [
    ['Fenômenos citados', { type: 'list', many: true, options: [...new Set(Object.values(eventos).flatMap((s) => [...s]))].sort(), description: 'Os fenômenos das fichas de evento deste texto. Aceita mais de um valor.' }, (id) => [...(eventos[id] ?? [])]],
    ['Número de palavras', { type: 'numeric', description: 'Tamanho do texto. Veja antes de comparar contagens: os textos têm tamanhos muito diferentes.' }, (id) => [String((doc.getState().sourceContents[guidDe[id]] ?? '').split(/\s+/).filter(Boolean).length || '')].filter(Boolean)],
    ['Uma pessoa moradora fala', { type: 'yesno', description: 'Só para audiências, conversas e entrevistas. Relatórios e reportagens ficam sem valor.' }, (id) => (/^[BF]/.test(id) ? ['Sim'] : /^C/.test(id) ? ['Não'] : /^A/.test(id) ? [[...falamEm(id)].some((n) => moradores.has(n)) ? 'Sim' : 'Não'] : [])],
    ['Título na fonte', { type: 'text', description: 'O título com que o material foi publicado. A autoria e a licença estão na nota 3 do caderno de abertura.' }, (id) => (/^B/.test(id) ? ['Waterproofing Data Project: Flood Memory Interviews'] : /^C/.test(id) ? ['Local Climate Governance in Southeastern Brazil'] : /^F[1-5]/.test(id) ? ['Evaluation interviews on flood resilience improvement, Katakwi District'] : id === 'F6' ? ['Transcripts on seasonal climate forecasts, Malawi'] : /^A/.test(id) ? ['Notas taquigráficas de audiência pública'] : [])],
    ['Quem responde pelo problema', { type: 'list', options: ['Poder público', 'População', 'Os dois', 'Ninguém em especial'], description: 'A quem a fala atribui, sobretudo, a responsabilidade. Três leituras de IA classificaram os textos B e C em separado: compare-as em Concordância entre codificadores, na aba Atributos.' }, (id) => (CLASSES[id] ? [CLASSES[id].responsavel[0]] : [])],
    ['Olhar para o futuro', { type: 'list', options: ['Esperança', 'Preocupação', 'Os dois', 'Não fala do futuro'], description: 'O tom ao falar do que vem. Só nos textos B e C.' }, (id) => (CLASSES[id] ? [CLASSES[id].futuro[0]] : [])],
    ['Conta uma enchente vivida', { type: 'yesno', description: 'Sim, quando a pessoa narra uma enchente que ela, a casa ou a rua dela viveu. Só nos textos B e C.' }, (id) => (CLASSES[id] ? [CLASSES[id].viveu[0]] : [])]
  ]
  const cat = {}
  for (const [nome, d, valor] of NOVOS) {
    cat[nome] = atributo(nome, d)
    const v = porId(valor)
    setManyValues(v.map((x) => ({ ...x, categoryGuid: cat[nome] })))
    t.log(`${nome}: ${v.length} documentos; ${JSON.stringify(v.slice(0, 40).map((x) => x.values.join('/'))).slice(0, 500)}`)
  }

  // ---- consultas de tipos que faltavam
  const c = (id) => ({ type: 'code', codeGuid: k[id], includeSubcodes: true })
  const texto = (searchText) => ({ type: 'text', searchText, wholeWord: true })
  const agora = new Date().toISOString()
  const MAIS = [
    ['Medo e chuva na mesma frase', { type: 'sameSentence', condition1: texto('medo'), condition2: texto('chuva') }],
    ['Propostas feitas depois de cobrar', { type: 'followedBy', condition1: c('d2'), condition2: c('d4') }]
  ]
  const tem = new Set(consulta.getState().savedQueries.map((q) => q.name))
  consulta.getState().setSavedQueries([...consulta.getState().savedQueries, ...MAIS.filter(([n]) => !tem.has(n)).map(([name, codeCondition]) => ({ guid: generateGuid(), name, query: { documentFilter: {}, codeCondition }, createdDateTime: agora }))])
  for (const [name] of MAIS) {
    consulta.getState().runSavedQuery(consulta.getState().savedQueries.find((q) => q.name === name).guid)
    await t.sleep(300)
    await t.until(() => !consulta.getState().isLoading, 30000)
    t.check(`consulta: ${name}`, consulta.getState().results.length > 0, `${consulta.getState().results.length}`)
  }
  consulta.getState().clearQuery()

  // ---- memos de todos os tipos
  const guardar = (type, title, content, opts, mesmo) => {
    const antes = memo.getState().memos.find((m) => m.type === type && mesmo(m))
    if (antes) memo.getState().updateMemo({ ...antes, title, content, ...opts })
    else memo.getState().addMemo(type, title, { content, ...opts })
  }
  const TRECHOS = {
    m2: ['O aviso que vem do céu', 'Ela lê a nuvem antes de qualquer aviso oficial, e age: “eu já caio fora”. Nos textos de Uganda, o vento cumpre o mesmo papel. O código *Ler os sinais* nasceu de falas como esta.'],
    c4: ['Ela se corrige', '“Sabia não, eu sei!” Ficar não é falta de informação. O motivo vem logo depois: era o que dava para comprar. Contraria a ideia de que basta avisar sobre o risco.'],
    s6: ['Uma afirmação forte, de uma fala só', 'A fala liga remédio a não conseguir fugir. O texto não traz dado que confirme. Vale como crítica de quem trabalha com cuidado, e não como fato.'],
    r2: ['Culpa ou observação?', 'Ele descreve o que vê no córrego. O código reúne quem culpa moradores e quem recusa essa culpa. Seria um bom candidato a *Dividir em subcódigos*.'],
    e2: ['Um caso que contraria o padrão', 'Aqui a obra funcionou: limparam o esgoto e os vizinhos pararam de se afligir com a chuva. Conferir antes de escrever que o poder público está sempre ausente.']
  }
  for (const [id, [title, content]] of Object.entries(TRECHOS)) {
    const e = D.exemplos[id], a = achar(e.doc, e.p, e.q)
    if (!a) { t.check(`trecho do memo ${id}`, false); continue }
    guardar('content', title, content, { sourceGuid: guidDe[e.doc], startPosition: a.start, endPosition: a.end }, (m) => m.sourceGuid === guidDe[e.doc] && m.startPosition === a.start)
  }
  const CONSULTAS = {
    'Medo na voz de moradores': 'Um código, só na pasta das memórias. O modo mais simples de consulta.',
    'Abandono e cobrança no mesmo trecho': 'Usa *se sobrepõe a*: dois códigos dados a trechos que se cruzam. Mostra quando a queixa vira cobrança.',
    'Desigualdade dentro de um pedido': 'Também usa sobreposição. Leia os resultados: nem todo pedido que cita raça ou classe pede algo sobre raça ou classe.',
    'Aviso oficial ou vigilância caseira': 'Usa *ou*: junta dois códigos que respondem à mesma pergunta, como a pessoa fica sabendo.',
    'Sinais da chuva sem aviso oficial': 'Usa *e* com *não*. O “não” tira só o trecho que também tem o código de aviso, e não o documento inteiro.',
    'Palavras de alerta (curinga)': 'O asterisco vale por qualquer final: alerta, alertas, alertar. Traz também usos que não são de aviso de desastre.',
    'Sirene, apito ou alarme (expressão regular)': 'Procura três palavras, no singular e no plural, de uma vez.',
    'Frases com “deveria”': 'Traz a frase inteira. É um atalho para achar cobranças que não foram ditas como pedido.',
    'Medo e chuva na mesma frase': 'As duas palavras precisam estar na mesma frase, em qualquer ordem. Compare com o código *Medo e ansiedade*, que também alcança o medo dito com outras palavras.',
    'Propostas feitas depois de cobrar': 'Usa *seguido de*: um trecho de cobrança e, depois dele, uma proposta. A ordem é a do texto, e nem sempre a da ideia.'
  }
  for (const q of consulta.getState().savedQueries) if (CONSULTAS[q.name]) guardar('saved-query', `Memo: ${q.name}`, CONSULTAS[q.name], { queryGuid: q.guid }, (m) => m.queryGuid === q.guid)
  const plan = fontes().find((s) => s.sourceType === 'survey'), pesquisa = plan.formatData.survey
  const pergunta = (re) => pesquisa.questions.find((q) => re.test(q.text ?? q.label ?? q.name ?? ''))
  const qLivre = pergunta(/Hay algo importante/), qPrim = pergunta(/criterios 1 a 4/), r11 = pesquisa.respondents.find((r) => JSON.stringify(r).includes('Campo santo'))
  t.check('pergunta e respondente da planilha', !!qLivre && !!r11, JSON.stringify([Object.keys(pesquisa.questions[0]), Object.keys(pesquisa.respondents[0])]))
  if (qLivre && r11) {
    guardar('survey-question', 'Pergunta aberta no fim', 'Quase todas as respostas pedem respeito ao lugar como campo-santo. Quem respondeu em branco pode não ter tido nada a acrescentar, ou ter cansado do questionário: não dá para saber.', { sourceGuid: plan.guid, questionGuid: qLivre.id }, (m) => m.questionGuid === qLivre.id)
    guardar('survey-respondent', 'Uma resposta coerente do começo ao fim', 'As duas respostas abertas desta pessoa dizem a mesma coisa: o lugar é sagrado, e o turismo tem limite.', { sourceGuid: plan.guid, respondentId: r11.id }, (m) => m.respondentId === r11.id)
    guardar('survey-cell', 'Duas palavras que bastam', '“Campo santo” é cemitério. A resposta mais curta da planilha é também a que melhor explica o código *Memória pública*.', { sourceGuid: plan.guid, surveyCell: { respondentId: r11.id, questionId: qLivre.id } }, (m) => m.surveyCell?.respondentId === r11.id)
  }
  guardar('analysis', 'Hipótese: há dois sistemas de alerta', 'Um vem do governo: boletim, sirene, mensagem. O outro vem da nuvem, do vento e do vizinho. Moradores usam os dois, e confiam mais no segundo quando o primeiro falhou antes.\n\n**A favor:** *Ler os sinais* e *Vigiar, avisar e sair* andam juntos nas memórias.\n\n**Contra:** nas audiências, moradores também cobram sirene e aviso.\n\n**Falta ver:** se quem recebeu um aviso que funcionou deixa de olhar o céu.', {}, (m) => /dois sistemas/.test(m.title))
  guardar('project', 'O que faltaria numa pesquisa de verdade', '- Uma segunda pessoa, e não outra IA, para codificar parte dos textos.\n- Ouvir moradores depois das obras, para saber se elas bastaram.\n- Entrevistas com quem saiu do bairro: quem aparece aqui é quem ficou.\n- Voltar aos participantes com o resultado.', {}, () => true)

  // ---- relações de casos e de atributos
  const tipoProprio = (nome) => createLinkType(nome, 'directed')
  const DEFENDE = tipoProprio('defende'), CRITICA = tipoProprio('critica')
  t.check('tipos próprios de relação', !!DEFENDE && !!CRITICA)
  const quemFala = (id, a) => {
    for (const s of fontes().find((x) => x.guid === guidDe[id]).selections) if (s.startPosition <= a.start && s.endPosition >= a.end) for (const x of s.codings) if (casoGuid[x.codeGuid]) return x.codeGuid
    return null
  }
  const deCasos = []
  for (const [id, typeGuid, comment] of [['d2', DEFENDE, 'Pede que a responsabilidade recaia sobre o poder público, e não sobre quem mora na encosta.'], ['d3', DEFENDE, 'Defende que o conhecimento de pescadores entre no enfrentamento.'], ['s4', DEFENDE, 'Pede um lugar de acolhimento, com apoio psicológico e convivência.'], ['d1', DEFENDE, 'Diz que há planos em andamento sem discussão com a população.'], ['s6', CRITICA, 'Relata que adultos medicados não conseguiram fugir a tempo.']]) {
    const e = D.exemplos[id], a = achar(e.doc, e.p, e.q), quem = a && quemFala(e.doc, a)
    if (!quem) { t.check(`quem fala no trecho de ${id}`, false); continue }
    const from = { kind: 'case', guid: quem }, to = { kind: 'code', guid: k[id] }
    if (!existingLink(typeGuid, from, to)) createLink({ typeGuid, from, to, comment, evidence: { sourceGuid: guidDe[e.doc], start: a.start, end: a.end, text: a.text } })
    deCasos.push(existingLink(typeGuid, from, to))
  }
  const associado = READY_LINK_TYPES.find((x) => x.key === 'associated').guid
  const papel = { kind: 'category', guid: tag.getState().categories.find((x) => x.name === 'Papel').guid }, abandono = { kind: 'code', guid: k.e1 }
  if (!existingLink(associado, papel, abandono)) createLink({ typeGuid: associado, from: papel, to: abandono, comment: 'Moradores e lideranças dedicam mais fala a este assunto do que a gestão pública. Veja a análise “Quanto de cada fala trata do assunto, por papel”.' })
  deCasos.push(existingLink(associado, papel, abandono))
  t.check('relações de casos e atributos', deCasos.filter(Boolean).length === 6, `${labiiaData().links.length} no total`)

  // ---- dois mapas: quem defende o quê, e o caminho do trecho à conclusão
  const m1 = bringLinks({ elements: [], connections: [] }, deCasos.filter(Boolean), { x: 0, y: 0 })
  let yc = 0, yk = 0
  for (const e of m1.elements) { const alvo = deCasos.some((l) => l?.to.guid === e.entityGuid); e.x = alvo ? 520 : 60; e.y = 60 + 90 * (alvo ? yk++ : yc++) }
  const { ELEMENT_DIMS } = await t.module('components/Analysis/RelationshipMap/types')
  const el = (kind, label, x, y, mais = {}) => ({ id: generateGuid(), kind, label, x, y, width: ELEMENT_DIMS[kind].w, height: ELEMENT_DIMS[kind].h, ...mais })
  const cor = (g) => cod.getState().findCode(g)?.color
  const cita = (id) => { const e = D.exemplos[id], a = achar(e.doc, e.p, e.q); const q = citacao.getState().quotes.find((x) => x.sourceGuid === guidDe[e.doc] && x.startPosition === a.start); return q && [q, a, e] }
  const elQuote = (id, x, y) => { const v = cita(id); if (!v) { t.check(`citação ${id}`, false); return null } const [q, a, e] = v; return el('quote', fontes().find((s) => s.guid === guidDe[e.doc]).name, x, y, { entityGuid: q.guid, snippet: a.text, sourceGuid: guidDe[e.doc], startPosition: a.start, endPosition: a.end }) }
  const codigo = (id, x, y) => el('code', cod.getState().findCode(k[id]).name, x, y, { entityGuid: k[id], codeColor: cor(k[id]) })
  const analise = (nome, x, y) => { const a = proj.getState().savedAnalyses.find((b) => b.name === nome); return el('analysis', nome, x, y, { entityGuid: a.guid, analysisToolType: a.toolType }) }
  const mm = memo.getState().memos.find((m) => /dois sistemas/.test(m.title)), qq = consulta.getState().savedQueries.find((q) => q.name === 'Sinais da chuva sem aviso oficial')
  const E = {
    pasta: el('folder', doc.getState().folders.find((f) => f.name.startsWith('2 ')).name, 40, 60, { entityGuid: doc.getState().folders.find((f) => f.name.startsWith('2 ')).guid }),
    b3: el('document', fontes().find((s) => s.guid === guidDe.B3).name, 40, 150, { entityGuid: guidDe.B3, sourceType: 'text' }),
    a4: el('document', fontes().find((s) => s.guid === guidDe.A4).name, 40, 330, { entityGuid: guidDe.A4, sourceType: 'text' }),
    q1: elQuote('m2', 290, 128), q2: elQuote('a1', 290, 308),
    m2: codigo('m2', 600, 150), c2: codigo('c2', 600, 60), a1: codigo('a1', 600, 330),
    query: el('query', qq.name, 900, 60, { entityGuid: qq.guid }), matriz: analise('Matriz: prever, proteger-se e responder', 790, 240),
    memo: el('memo', mm.title, 860, 400, { entityGuid: mm.guid, snippet: mm.content.slice(0, 200) })
  }
  const liga = (a, b, label = '') => E[a] && E[b] && { id: generateGuid(), fromId: E[a].id, toId: E[b].id, arrowFrom: false, arrowTo: true, label }
  const mapas = [
    ['Quem defende o quê', { elements: m1.elements, freeTexts: [], connections: m1.connections, pan: { x: 0, y: 0 } }],
    ['Do trecho à conclusão', {
      elements: Object.values(E).filter(Boolean),
      freeTexts: [{ id: generateGuid(), kind: 'freetext', x: 500, y: 415, width: 300, height: 100, content: '**Conclusão provisória.** Quem mora na área de risco não espera só pelo aviso oficial. Falta procurar quem contrarie isso.' }],
      connections: [liga('pasta', 'b3'), liga('b3', 'q1', 'traz'), liga('a4', 'q2', 'traz'), liga('q1', 'm2', 'recebe o código'), liga('q2', 'a1', 'recebe o código'), liga('m2', 'c2', 'anda com'), liga('m2', 'query'), liga('m2', 'matriz'), liga('a1', 'matriz'), liga('query', 'memo'), liga('matriz', 'memo', 'sustenta')].filter(Boolean), pan: { x: 0, y: 0 }
    }]
  ]
  const causas = structuredClone(proj.getState().savedAnalyses.find((x) => x.name.startsWith('O que os textos dizem que causa')).config)
  arrumarMapa(causas.elements, causas.connections)
  proj.getState().setSavedAnalyses(proj.getState().savedAnalyses.map((x) => (x.name.startsWith('O que os textos dizem que causa') ? { ...x, config: causas } : x)))
  const nomesMapa = new Set(mapas.map(([n]) => n))
  const todos = await filtrar(t, [], { sourceGuids: ids.map((i) => guidDe[i]) })
  const { stopWordsText } = await t.module('components/Analysis/stop-words')
  const deveria = consulta.getState().savedQueries.find((q) => q.name === 'Frases com “deveria”').guid
  const OUTRAS = [
    ['word-frequencies', 'Palavras das frases com “deveria”', { docFilter: todos, groupBy: [], textSource: 'query', codeGuids: [], includeSubcodes: true, queryGuids: [deveria], includeWords: '', wordCount: 40, excludeWords: `${stopWordsText('pt-BR')}, por, eh, aí, né, aqui` }]
  ]
  const nomes = new Set([...nomesMapa, ...OUTRAS.map(([, n]) => n)])
  proj.getState().setSavedAnalyses([...proj.getState().savedAnalyses.filter((a) => !nomes.has(a.name)),
    ...mapas.map(([name, config]) => ({ guid: generateGuid(), toolType: 'relationship-map', name, config, createdDateTime: agora })),
    ...OUTRAS.map(([toolType, name, config]) => ({ guid: generateGuid(), toolType, name, config, createdDateTime: agora }))])
  await abrirCada(t, OUTRAS.map(([, n]) => n))

  await salvar(t)
}
