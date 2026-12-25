// Relações entre códigos e o mapa que as mostra, consultas salvas, citações,
// atalhos e marca de lido.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const tag = (await t.module('stores/tag-store')).useTagStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const consulta = (await t.module('stores/query-store')).useQueryStore
  const citacao = (await t.module('stores/quote-store')).useQuoteStore
  const { generateGuid } = await t.module('utils/guid')
  const { createLink, READY_LINK_TYPES } = await t.module('labiia/links/edit')
  const { bringLinks } = await t.module('labiia/links/map-links')
  const { labiiaData } = await t.module('labiia/state/store')
  const { markAsRead } = await t.module('labiia/reading/reading')
  const guidDe = fontesPorId(doc), codigo = codigosPorId(D, cod)
  const achar = localizador(D, guidDe, doc)
  const nomeDe = (id) => doc.getState().sources.find((s) => s.guid === guidDe[id]).name

  // ---- relações: cada uma apoiada num trecho que a afirma
  const TIPO = { causa: 'causes', contradiz: 'contradicts', 'parte de': 'partOf', 'associado a': 'associated' }
  const vistas = new Set()
  for (const r of D.relacoes) {
    const chave = r.tipo === 'causa' || r.tipo === 'parte de' ? `${r.tipo}${r.de}${r.para}` : r.tipo + [r.de, r.para].sort().join('')
    if (vistas.has(chave)) continue
    vistas.add(chave)
    const a = achar(r.doc, r.p, r.q)
    const s = a && doc.getState().sources.find((x) => x.guid === guidDe[r.doc]).selections.find((x) => x.startPosition === a.start && x.endPosition === a.end)
    if (!s) { t.check(`trecho da relação ${r.id}`, false); continue }
    createLink({
      typeGuid: READY_LINK_TYPES.find((x) => x.key === TIPO[r.tipo]).guid,
      from: { kind: 'code', guid: codigo[r.de] }, to: { kind: 'code', guid: codigo[r.para] }, comment: r.por,
      evidence: { sourceGuid: guidDe[r.doc], selectionGuid: s.guid, start: a.start, end: a.end, text: a.text }
    })
  }
  const links = labiiaData().links
  t.check('relações', links.length === vistas.size, `${links.length}`)

  // ---- mapa: quem causa fica à esquerda do que é causado
  const m = bringLinks({ elements: [], connections: [] }, links, { x: 0, y: 0 })
  arrumarMapa(m.elements, m.connections)
  const agora = new Date().toISOString()
  const salvas = proj.getState().savedAnalyses ?? []
  proj.getState().setSavedAnalyses([...salvas, { guid: generateGuid(), toolType: 'relationship-map', name: 'O que os textos dizem que causa o quê', config: { elements: m.elements, freeTexts: [], connections: m.connections, pan: { x: 0, y: 0 } }, createdDateTime: agora }])

  // ---- consultas salvas
  const pasta = (n) => doc.getState().folders.find((f) => f.name.startsWith(n)).guid
  const c = (id) => ({ type: 'code', codeGuid: codigo[id], includeSubcodes: true })
  const texto = (searchText, mais) => ({ type: 'text', searchText, ...mais })
  const LISTA = [
    ['Medo na voz de moradores', { folderGuids: [pasta('2 ')] }, c('s1')],
    ['Abandono e cobrança no mesmo trecho', {}, { type: 'overlap', condition1: c('e1'), condition2: c('d2') }],
    ['Desigualdade dentro de um pedido', {}, { type: 'overlap', condition1: c('r5'), condition2: c('d4') }],
    ['Aviso oficial ou vigilância caseira', {}, { type: 'or', conditions: [c('a1'), c('c2')] }],
    ['Sinais da chuva sem aviso oficial', {}, { type: 'and', conditions: [c('m2'), { type: 'not', condition: c('a1') }] }],
    ['Palavras de alerta (curinga)', {}, texto('alert*', { mode: 'wildcard', foldAccents: true })],
    ['Sirene, apito ou alarme (expressão regular)', {}, texto('\\b(sirenes?|apitos?|alarmes?)\\b', { mode: 'regex', foldAccents: true })],
    ['Frases com “deveria”', {}, texto('deveria', { wholeWord: true, sentences: true })]
  ]
  const { executeQuery } = await t.module('utils/query-engine')
  consulta.getState().setSavedQueries(LISTA.map(([name, documentFilter, codeCondition]) => ({ guid: generateGuid(), name, query: { documentFilter, codeCondition }, createdDateTime: agora })))
  for (const q of consulta.getState().savedQueries) {
    consulta.getState().runSavedQuery(q.guid)
    await t.sleep(300)
    await t.until(() => !consulta.getState().isLoading, 30000)
    t.check(`consulta: ${q.name}`, consulta.getState().results.length > 0, `${consulta.getState().results.length}`)
  }
  consulta.getState().clearQuery()

  // ---- citações: uma por ideia que o relatório usa
  for (const id of ['v1', 'v2', 'p5', 's1', 's6', 'm1', 'm2', 'c2', 'c4', 'k1', 'e1', 'e3', 'a1', 'h1', 'r1', 'r2', 'r5', 'd1', 'd3', 'd4']) {
    const x = D.exemplos[id]
    const a = x?.p && achar(x.doc, x.p, x.q)
    if (a) citacao.getState().addQuote(guidDe[x.doc], nomeDe(x.doc), a.start, a.end, a.text)
    else t.log(`sem citação ${id}`)
  }
  t.check('citações', citacao.getState().quotes.length >= 18, `${citacao.getState().quotes.length}`)

  // ---- atalhos de codificação e marca de lido
  ;['e1', 'd4', 'r5', 'k1', 'c2', 's1', 'a1', 'd1', 'm2'].forEach((id, i) => cod.getState().setCodeHotkey(codigo[id], i + 1))
  markAsRead(doc.getState().sources.map((s) => s.guid))
  await salvar(t)
}
