// Fontes, pastas, livro de códigos, trechos codificados, atributos, casos,
// fichas e memos: tudo o que foi decidido na leitura, conferido no texto que o
// programa de fato guardou.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const tag = (await t.module('stores/tag-store')).useTagStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const { sourceTypeFromExtension } = await t.module('utils/format-registry')
  const { generateGuid } = await t.module('utils/guid')
  const { setManyValues } = await t.module('labiia/attributes/subjects')
  const { findSpeakers } = await t.module('labiia/cases/detect')
  const { assignSpeakers, createCase, setWholeDocuments, projectCases } = await t.module('labiia/cases/edit')
  const { createRecordType, createRecord } = await t.module('labiia/records/edit')
  const { editLabiia } = await t.module('labiia/state/edit')
  const eu = proj.getState().creatingUserGUID

  // ---- pastas e fontes
  const pastas = {}, guidDe = {}
  const pasta = (nome) => (pastas[nome] ??= doc.getState().addFolder(nome, null))
  const base = `${WORK}/montagem/fontes/`
  const nomes = [...D.fontes].sort((a, b) => a.id.localeCompare(b.id))
  for (const f of nomes) {
    await t.call('automation_grant', { path: base + f.nome })
    const [lido] = await window.api.readTextFiles([base + f.nome])
    if (!lido || lido.error) { t.check(`leu ${f.nome}`, false, lido?.error); continue }
    const tipo = sourceTypeFromExtension(lido.extension)
    const guid = doc.getState().addSource(f.titulo, lido.content, tipo !== 'text' ? tipo : undefined, lido.formatting)
    doc.getState().moveSourceToFolder(guid, pasta(f.pasta))
    guidDe[f.id] = guid
  }
  t.check('fontes importadas', Object.keys(guidDe).length === D.fontes.length, `${Object.keys(guidDe).length}`)

  // ---- livro de códigos
  const codigo = {}
  for (const cat of D.livro) {
    const pai = cod.getState().addCode(cat.nome, cat.cor, null)
    cod.getState().setCodeDescription(pai, cat.definicao)
    for (const c of cat.codigos) {
      const g = (codigo[c.id] = cod.getState().addCode(c.nome, cat.cor, pai))
      const ex = D.exemplos[c.id]
      const fonte = ex && D.fontes.find((f) => f.id === ex.doc)
      cod.getState().setCodeDescription(g, [c.definicao, `Usar quando: ${c.usar}`, `Não usar: ${porNome(D, c.nao)}`, ex ? `Exemplo: “${ex.q}” (${fonte ? fonte.titulo : 'E2 Consulta participativa, Armero'})` : ''].filter(Boolean).join('\n\n'))
    }
  }
  t.check('códigos', Object.keys(codigo).length === D.livro.reduce((n, c) => n + c.codigos.length, 0), `${Object.keys(codigo).length}`)

  const achar = localizador(D, guidDe, doc)

  // ---- trechos
  const novas = {}, perdidos = []
  let codificacoes = 0
  for (const x of D.trechos) {
    const a = achar(x.doc, x.p, x.q)
    if (!a) { perdidos.push(`${x.doc} p${x.p}`); continue }
    const lista = (novas[x.doc] ??= new Map())
    const chave = `${a.start}:${a.end}`
    let s = lista.get(chave)
    if (!s) lista.set(chave, (s = { guid: generateGuid(), name: a.text.slice(0, 60), startPosition: a.start, endPosition: a.end, creatingUser: eu, creationDateTime: x.codigos[0].em, codings: [] }))
    for (const c of x.codigos) if (!s.codings.some((y) => y.codeGuid === codigo[c.c])) {
      s.codings.push({ guid: generateGuid(), codeGuid: codigo[c.c], creatingUser: eu, creationDateTime: c.em }); codificacoes++
    }
  }
  doc.setState((s) => ({ sources: s.sources.map((f) => {
    const id = Object.keys(guidDe).find((k) => guidDe[k] === f.guid)
    return novas[id] ? { ...f, selections: [...f.selections, ...novas[id].values()].sort((a, b) => a.startPosition - b.startPosition) } : f
  }) }))
  proj.getState().markDirty()
  t.check('todo trecho está no texto do programa', perdidos.length === 0, perdidos.slice(0, 12).join(', ') || `${D.trechos.length} trechos, ${codificacoes} codificações`)

  // ---- consulta de Armero: uma linha é uma resposta
  const { profileColumns, toGrid, detectPreset, applyPlan, keptCells } = await t.module('labiia/tabular-import/model')
  const { localeOf } = await t.module('labiia/tabular-import/values')
  const { readTable, releaseTable, toCsv } = await t.module('labiia/tabular-import/reader')
  const { commitImport } = await t.module('labiia/tabular-import/commit')
  await t.call('automation_grant', { path: base + D.consulta.nome })
  const [plan] = await window.api.readTextFiles([base + D.consulta.nome])
  const tab = await readTable(plan.sheetToken, {})
  const grade = toGrid(tab.rows, 1, 'xlsx')
  const cols = profileColumns(grade, 'pt-BR', detectPreset(tab.rows)).map((c) => {
    const h = grade.headerRows[0][c.index]
    if (c.index === 0) return { ...c, role: 'name' }
    if (D.consulta.abertas.includes(h)) return { ...c, role: 'text', surveyType: 'open-ended' }
    if (c.index <= 2) return { ...c, role: 'attribute', attributeType: 'list', attributeName: h, cardinality: 'one' }
    return { ...c, role: 'closed', surveyType: 'single-choice' }
  })
  const plano = { target: 'records', name: D.consulta.nome.replace(/\.xlsx$/, ''), columns: cols, locale: localeOf('pt-BR'), duplicates: 'add' }
  const saida = applyPlan(grade, plano, { categories: tag.getState().categories, documentNames: [] })
  const feito = commitImport(saida, plano, { folderGuid: pasta('5 Armero, Colômbia (espanhol)'), lexicalUnit: 'row', csv: toCsv(keptCells(grade, plano)) })
  void releaseTable(plan.sheetToken)
  const e2 = (guidDe.E2 = feito.sourceGuids[0])
  const inq = doc.getState().sources.find((s) => s.guid === e2).formatData.survey
  t.check('consulta importada', inq.respondents.length === 53, `${inq.respondents.length} respostas; ${inq.questions.map((q) => q.type).join(' ')}`)
  let semCelula = 0
  for (const c of D.consulta.celulas) {
    const r = inq.respondents.find((x) => x.displayName === c.r)
    const q = inq.questions.find((x) => x.text === c.q)
    const resp = r && q ? r.answers[q.id] : ''
    const at = typeof resp === 'string' ? resp.indexOf(c.t) : -1
    if (at < 0) { semCelula++; t.log(`sem célula ${c.r} ${c.q}`); continue }
    const start = Array.from(resp.slice(0, at)).length
    const s = doc.getState().addSelection(e2, start, start + Array.from(c.t).length, c.t.slice(0, 60), undefined, { respondentId: r.id, questionId: q.id })
    for (const k of c.c) doc.getState().addCodingToSelection(e2, s, codigo[k])
  }
  t.check('respostas abertas codificadas', semCelula === 0, `${D.consulta.celulas.length}`)

  // ---- atributos dos documentos
  const lista = (k) => [...new Set(nomes.map((f) => f.atrib[k]).filter(Boolean))]
  const cat = {}
  for (const k of ['Idioma', 'País', 'Tipo de fonte', 'Lugar']) cat[k] = tag.getState().createCategory(k, 'list', lista(k))
  cat['Data do registro'] = tag.getState().createCategory('Data do registro', 'date')
  cat['Papel'] = tag.getState().createCategory('Papel', 'list', D.papeis)
  const sobre = {
    Idioma: ['Língua do texto. Use no filtro antes de uma análise léxica: cada análise lê uma língua.', ['document']],
    'País': ['País de que o texto trata.', ['document']],
    'Tipo de fonte': ['Como o texto foi produzido. Muda o que se pode concluir dele.', ['document']],
    Lugar: ['Onde se passa o que é contado. “Omitido” quando a fonte pediu anonimato.', ['document']],
    'Data do registro': ['Dia da audiência, da entrevista, da foto ou da publicação. Vazio quando a fonte não informa.', ['document']],
    Papel: ['De que lugar a pessoa fala, como ela ou a mesa se apresentou. Nada além disso foi atribuído a ninguém.', ['case']]
  }
  editLabiia((d) => ({ attributeMeta: { ...d.attributeMeta, ...Object.fromEntries(Object.entries(sobre).map(([k, [description, appliesTo]]) => [cat[k], { ...(d.attributeMeta[cat[k]] ?? {}), cardinality: 'one', description, appliesTo }])) } }))
  const valores = nomes.flatMap((f) => Object.entries(f.atrib).filter(([, v]) => v).map(([k, v]) => ({ ref: { kind: 'document', sourceGuid: guidDe[f.id] }, categoryGuid: cat[k], values: [v] })))
  for (const [k, v] of [['Idioma', 'Espanhol'], ['País', 'Colômbia'], ['Tipo de fonte', 'Consulta pela internet'], ['Lugar', 'Armero, Colômbia']]) valores.push({ ref: { kind: 'document', sourceGuid: e2 }, categoryGuid: cat[k], values: [v] })
  setManyValues(valores)

  // ---- quem fala
  const estranhos = new Set()
  // A transcrição do grupo focal não separa as pessoas: elas entram como um caso só.
  const GRUPO = 'Grupo focal de Zomba (falas não separadas)'
  for (const f of nomes) {
    if (D.inteiros[f.id]) continue
    const texto = doc.getState().sourceContents[guidDe[f.id]]
    const achado = findSpeakers(texto) ?? { speakers: [] }
    // Quem fala uma vez só não é reconhecido sozinho: entra pelo nome, como a pessoa faria marcando a fala.
    let em = 0
    for (const linha of texto.split('\n')) {
      const m = /^([^:\[\]]{4,60}): (.+)$/u.exec(linha)
      if (m && (m[1] in D.casos || m[1] === 'Pesquisadora' || (f.id === 'F6' && m[1] === 'Participant')) && !achado.speakers.some((s) => s.label === m[1] && !s.meu)) {
        let s = achado.speakers.find((x) => x.label === m[1])
        if (!s) achado.speakers.push((s = { label: m[1], turns: [], meu: true }))
        const ini = em + Array.from(m[1]).length + 2
        s.turns.push({ start: ini, end: em + Array.from(linha).length })
      }
      em += Array.from(linha).length + 1
    }
    if (!achado.speakers.length) { t.log(`sem falantes: ${f.id}`); continue }
    const quem = []
    for (const s of achado.speakers) {
      const nome = f.id === 'F6' && s.label === 'Participant' ? GRUPO : D.mesma[s.label] ?? s.label
      const pesquisa = /^(pesquisador|interviewer|moderator|facilitator)/i.test(nome)
      if (!pesquisa && nome !== GRUPO && !(nome in D.casos)) { estranhos.add(`${f.id}:${nome}`); continue }
      const existe = projectCases().find((c) => c.name === nome)
      quem.push({ label: s.label, to: existe ? { codeGuid: existe.codeGuid } : { name: nome }, role: pesquisa ? 'moderator' : 'participant', turns: s.turns })
    }
    if (quem.length) assignSpeakers(guidDe[f.id], quem)
  }
  if (estranhos.size) t.log('fora da lista: ' + [...estranhos].slice(0, 30).join(' | '))
  for (const [id, c] of Object.entries(D.inteiros)) setWholeDocuments([guidDe[id]], createCase(c.nome, { role: 'participant' }))
  const casos = projectCases()
  const papel = (n) => n === GRUPO ? D.papeis[0] : D.casos[n] ?? Object.values(D.inteiros).find((c) => c.nome === n)?.papel
  setManyValues(casos.filter((c) => papel(c.name)).map((c) => ({ ref: { kind: 'case', codeGuid: c.codeGuid }, categoryGuid: cat.Papel, values: [papel(c.name)] })))
  const faltam = Object.keys(D.casos).filter((n) => !casos.some((c) => c.name === (D.mesma[n] ?? n)))
  t.check('toda pessoa que fala tem um caso', faltam.length === 0, faltam.join(', ') || `${casos.length} casos`)

  // ---- fichas
  const TIPOS = {
    evento: ['Evento de desastre', 'Um acontecimento contado por quem fala, com o que ela ou ele informou. Relatos diferentes do mesmo evento ficam em fichas separadas: os números divergem entre as falas.', [['Nome', 'text'], ['Fenômeno', 'list'], ['Lugar', 'text'], ['Quando', 'text'], ['Mortes informadas', 'text'], ['Danos descritos', 'longtext']]],
    medida: ['Medida pública', 'O que governos, projetos ou parlamentos fizeram, prometeram ou deixaram parado, na avaliação de quem fala.', [['Medida', 'text'], ['Área', 'list'], ['Responsável', 'text'], ['Situação', 'list'], ['Avaliação de quem fala', 'list']]],
    reivindicacao: ['Reivindicação', 'Um pedido ou uma recomendação, com quem pede, a quem e por quê.', [['O que se pede', 'text'], ['A quem', 'text'], ['Quem pede', 'text'], ['Por quê', 'longtext']]]
  }
  const tipo = {}
  for (const [k, [name, description, campos]] of Object.entries(TIPOS)) {
    const fields = campos.map(([nome, type]) => ({
      guid: generateGuid(), name: nome, type, cardinality: 'one',
      ...(type === 'list' ? { listOptions: [...new Set(D.fichas.filter((f) => f.tipo === k).map((f) => f.valores[nome]).filter(Boolean))] } : {})
    }))
    tipo[k] = { guid: createRecordType({ name, description, fields }), fields }
  }
  let semTrecho = 0
  for (const f of D.fichas) {
    const a = achar(f.doc, f.p, f.q)
    if (!a) { semTrecho++; continue }
    const values = Object.fromEntries(tipo[f.tipo].fields.map((c) => [c.guid, f.valores[c.name] ? { state: 'filled', values: [String(f.valores[c.name])] } : { state: 'missing' }]))
    createRecord({ typeGuid: tipo[f.tipo].guid, about: { kind: 'document', sourceGuid: guidDe[f.doc] }, values, origin: 'ai', passages: [{ sourceGuid: guidDe[f.doc], selectionGuid: '', start: a.start, end: a.end, text: a.text }] })
  }
  t.check('fichas com o trecho que as sustenta', semTrecho === 0, `${D.fichas.length - semTrecho}`)

  // ---- memos
  for (const f of nomes) if (D.memos[f.id]) memo.getState().addMemo('document', `Memo: ${f.titulo}`, { content: D.memos[f.id].join('\n\n'), sourceGuids: [guidDe[f.id]] })
  memo.getState().addMemo('document', 'Memo: E2 Consulta participativa, Armero', { content: D.consulta.memo, sourceGuids: [e2] })
  for (const [c, texto] of Object.entries(D.memosDeCodigo ?? {})) memo.getState().addMemo('code', cod.getState().findCode(codigo[c]).name, { content: texto, codeGuid: codigo[c] })

  const s = doc.getState().sources
  t.log(`fontes ${s.length}; seleções ${s.reduce((n, x) => n + x.selections.length, 0)}; memos ${memo.getState().memos.length}`)
  await salvar(t)
}
