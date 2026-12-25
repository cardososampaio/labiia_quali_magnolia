// Usado por todos os passos: acha no texto do programa um trecho citado.
// O programa recompõe Word e PDF com outras quebras de linha, então a busca
// compara só letras e números e devolve a posição no texto original, em
// pontos de código, que é como o programa guarda os trechos.
function localizador(D, guidDe, doc) {
  const reduzir = (s) => {
    let txt = '', i = 0
    const at = []
    for (const ch of s) {
      for (const n of ch.normalize('NFKC').toLowerCase()) if (/[\p{L}\p{N}]/u.test(n)) {
        for (let u = 0; u < n.length; u++) at.push(i)
        txt += n
      }
      i++
    }
    return { txt, at, pontos: Array.from(s) }
  }
  const lida = {}, inicio = {}
  const preparar = (id) => {
    if (lida[id]) return
    const r = (lida[id] = reduzir(doc.getState().sourceContents[guidDe[id]] ?? ''))
    const ini = (inicio[id] = {})
    let de = 0
    for (const n of Object.keys(D.paragrafos[id]).map(Number).sort((a, b) => a - b)) {
      const p = reduzir(D.paragrafos[id][n]).txt
      const k = p ? r.txt.indexOf(p, de) : -1
      if (k >= 0) { ini[n] = [k, k + p.length]; de = k + p.length } else ini[n] = [de, null]
    }
  }
  const FIM = /[.!?…”"')\]]/
  return (id, p, q) => {
    preparar(id)
    const r = lida[id], alvo = reduzir(q).txt, [de, ate] = inicio[id][p]
    let k = r.txt.indexOf(alvo, de)
    if (k < 0 || (ate !== null && k + alvo.length > ate)) k = r.txt.indexOf(alvo)
    if (k < 0) return null
    let start = r.at[k], end = r.at[k + alvo.length - 1] + 1
    while (start > 0 && /^[“"'([¿¡]/.test(q) && /[“"'([¿¡]/.test(r.pontos[start - 1])) start--
    while (end < r.pontos.length && FIM.test(r.pontos[end]) && FIM.test(q[q.length - 1])) end++
    return { start, end, text: r.pontos.slice(start, end).join('') }
  }
}

/** As fontes pelo identificador que abre o nome ("A1", "B3"…). */
const fontesPorId = (doc) => Object.fromEntries(doc.getState().sources.flatMap((s) => { const m = /^([A-H]\d)\b/.exec(s.name); return m ? [[m[1], s.guid]] : [] }))

/** Os códigos da pesquisa pelo nome, e pelo identificador do livro. */
function codigosPorId(D, cod) {
  const porNome = {}
  const anda = (l) => { for (const c of l) { porNome[c.name] = c.guid; anda(c.children ?? []) } }
  anda(cod.getState().codes)
  return Object.fromEntries(D.livro.flatMap((c) => [[c.nome, porNome[c.nome]], ...c.codigos.map((x) => [x.id, porNome[x.nome]])]))
}

/** Abre análises salvas pelo nome, como quem clica nelas, e guarda o texto e o tempo de cada uma. */
async function abrirCada(t, nomes, ms = 2500) {
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const abas = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const { makeAnalysisTabId, makeMapTabId } = await t.module('utils/tab-ids')
  const mapasAbertos = (await t.module('stores/relationship-map-store')).useRelationshipMapStore
  for (const nome of nomes) {
    const a = proj.getState().savedAnalyses.find((x) => x.name === nome)
    // O programa abre os mapas de relações por um caminho próprio, e não como as outras análises.
    const mapa = a.toolType === 'relationship-map'
    const id = mapa ? makeMapTabId(a.guid) : makeAnalysisTabId(a.toolType, a.guid)
    if (mapa) mapasAbertos.getState().loadSavedMap(a.guid, a.name, { freeTexts: [], pan: { x: 0, y: 0 }, ...a.config })
    else abas.getState().add(id, { toolType: a.toolType, savedAnalysisGuid: a.guid, title: a.name, config: { ...a.config, guid: a.guid, name: a.name }, poppedOut: false })
    doc.getState().openToolTab(id)
    await t.sleep(ms)
    let partes = [...document.querySelectorAll('.analysis-section')].filter(t.visible)
    partes = partes.filter((e) => !partes.some((o) => o !== e && o.contains(e)))
    if (!partes.length) {
      let e = document.elementFromPoint(innerWidth / 2, innerHeight / 2)
      while (e?.parentElement && !e.parentElement.querySelector('.ribbon-tab')) e = e.parentElement
      partes = e ? [e] : []
    }
    const texto = partes.map((e) => e.innerText).join('\n')
    t.log(`ABRIU ${a.toolType} | ${nome} | ${texto.length} letras`)
    // Uma análise sem nenhum documento ou só com zeros abre sem erro, mas não mostra nada a quem estuda o exemplo.
    const vazia = /(^|\n)0 de \d+ documentos/.test(texto) || /(^|\n)Total\t0\t/.test(texto) || texto.length < 150
    if (/Ferramenta desconhecida/.test(texto)) t.check(`${nome}: abre`, false, texto.slice(0, 120))
    // Cada caixa do mapa tem de estar desenhada com o seu nome.
    if (mapa) { const caixas = [...document.querySelectorAll('[data-map-element]')].filter(t.visible).map((e) => e.innerText); const falta = a.config.elements.filter((e) => !caixas.some((c) => c.includes(e.label.slice(0, 12)))); t.check(`${nome}: caixas desenhadas`, !falta.length, `${a.config.elements.length - falta.length} de ${a.config.elements.length}${falta.length ? ': falta ' + falta.map((e) => e.label).join('; ') : ''}`) }
    if (vazia && !mapa) t.check(`${nome}: tem resultado`, false, texto.slice(0, 200).replace(/\n+/g, ' ¶ '))
    for (const parte of texto.replace(/\n+/g, ' ¶ ').match(/[\s\S]{1,1500}/g)?.filter((_, i, l) => i < 8 || i >= l.length - 6) ?? []) t.log(`TEXTO ${nome} :: ${parte}`)
    doc.getState().closeTab(id)
    if (mapa) mapasAbertos.getState().removeMap(a.guid)
    else abas.getState().remove(id)
    await t.sleep(200)
  }
}

/**
 * Põe as caixas de um mapa em colunas: de onde a seta sai fica à esquerda de onde ela chega.
 * Cada grupo de caixas ligadas fica junto, o maior primeiro, para as linhas não se cruzarem à toa.
 */
function arrumarMapa(elements, connections, passoX = 300, passoY = 74) {
  const sai = new Map(elements.map((e) => [e.id, []])), liga = new Map(elements.map((e) => [e.id, []]))
  for (const c of connections) { sai.get(c.fromId).push(c.toId); liga.get(c.fromId).push(c.toId); liga.get(c.toId).push(c.fromId) }
  const visto = new Set(), grupos = []
  for (const e of elements) if (!visto.has(e.id)) {
    const g = [], fila = [e.id]; visto.add(e.id)
    while (fila.length) { const a = fila.pop(); g.push(a); for (const b of liga.get(a)) if (!visto.has(b)) { visto.add(b); fila.push(b) } }
    grupos.push(g)
  }
  grupos.sort((a, b) => b.length - a.length)
  const porId = new Map(elements.map((e) => [e.id, e]))
  let topo = 40
  for (const g of grupos) {
    // A coluna é o caminho mais longo até a caixa; uma volta (A leva a B, que leva a A) não conta duas vezes.
    const col = new Map(g.map((id) => [id, 0])), estado = new Map(), volta = new Set(), ordem = []
    const anda = (a) => { estado.set(a, 1); for (const b of sai.get(a)) { if (estado.get(b) === 1) volta.add(a + b); else if (!estado.has(b)) anda(b) } estado.set(a, 2); ordem.unshift(a) }
    for (const id of g) if (!estado.has(id)) anda(id)
    for (const a of ordem) for (const b of sai.get(a)) if (!volta.has(a + b)) col.set(b, Math.max(col.get(b), col.get(a) + 1))
    // Quem não recebe seta fica ao lado de quem ela alcança, e não na primeira coluna.
    for (const a of [...ordem].reverse()) { const d = sai.get(a).filter((b) => !volta.has(a + b)); if (d.length) col.set(a, Math.min(...d.map((b) => col.get(b))) - 1) }
    const colunas = []
    for (const id of ordem) (colunas[col.get(id)] ??= []).push(id)
    const y = new Map(); colunas.forEach((c) => c.forEach((id, i) => y.set(id, i - c.length / 2)))
    for (let v = 0; v < 24; v++) for (const c of v % 2 ? [...colunas].reverse() : colunas) {
      const alvo = new Map(c.map((id) => { const l = liga.get(id).filter((b) => col.get(b) !== col.get(id)); return [id, l.length ? l.reduce((t, b) => t + y.get(b), 0) / l.length : y.get(id)] }))
      c.sort((a, b) => alvo.get(a) - alvo.get(b))
      const lugar = []; for (const id of c) lugar.push(Math.max(alvo.get(id), lugar.length ? lugar.at(-1) + 1 : -Infinity))
      const desvio = c.reduce((t, id, i) => t + lugar[i] - alvo.get(id), 0) / c.length
      c.forEach((id, i) => y.set(id, lugar[i] - desvio))
    }
    const menor = Math.min(...y.values())
    for (const id of g) Object.assign(porId.get(id), { x: 40 + col.get(id) * passoX, y: Math.round(topo + (y.get(id) - menor) * passoY) })
    topo += (Math.max(...y.values()) - menor) * passoY + passoY + 26
  }
}

/** O filtro de documentos de uma análise, desenhado como o seletor do programa desenha: é o desenho que vale. */
async function filtrar(t, folderGuids, mais = {}) {
  const { emptyDocumentFilter } = await t.module('utils/document-graph')
  const { graphFromFilter } = await import(location.origin + '/components/DocumentSelector/DocumentSelector.tsx')
  const f = { ...emptyDocumentFilter(), folderGuids, ...mais }
  const graph = graphFromFilter(f, [])
  return graph ? { ...f, graph } : f
}

/** No livro de trabalho um código remete a outro pela sigla (“use v5”); quem lê o projeto só conhece os nomes. */
const REMISSAO = /\b(use|ou) ([a-z]\d)\b/g
function porNome(D, texto) {
  const nome = Object.fromEntries(D.livro.flatMap((c) => c.codigos.map((x) => [x.id, x.nome])))
  return texto.replace(REMISSAO, (tudo, antes, id) => (nome[id] ? `${antes} “${nome[id]}”` : tudo))
}

/** Os seis textos que as duas outras codificadoras também leram. */
const TEXTOS_COMPARADOS = 'A5 B2 B5 C2 C4 F5'.split(' ')

/** Os três atributos que as três leituras classificaram em separado, nos textos B e C. */
const ATRIBUTOS_COMPARADOS = [
  ['Quem responde pelo problema', 'responsavel', 'list', ['Poder público', 'População', 'Os dois', 'Ninguém em especial']],
  ['Olhar para o futuro', 'futuro', 'list', ['Esperança', 'Preocupação', 'Os dois', 'Não fala do futuro']],
  ['Conta uma enchente vivida', 'viveu', 'yesno', []]
]

/** Assume o projeto quando a cópia veio em uso por outro nome, ou já entregue: sem isso o programa só deixa ler. */
async function assumir(t) {
  const proj = (await t.module('stores/project-store')).useProjectStore
  const eu = (await t.module('stores/preferences-store')).usePreferencesStore.getState().userName.trim()
  proj.getState().setCheckoutMarker((await window.api.checkOutProject(proj.getState().filePath, eu, true)).marker)
}
