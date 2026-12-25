// Faz os exercícios que o Mapa de recursos ensina, com as funções dos próprios
// botões do programa, para nenhum deles falhar com quem segue o guia. Rode
// sempre numa cópia: os códigos e as codificações mudam.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const M = await t.module('components/Analysis/intercoder/intercoder-model')
  const { openProjectCoder, fileCoder } = await t.module('components/Analysis/intercoder/load-coders')
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod)
  await assumir(t)
  const arquivos = ['B', 'C'].map((x) => `${WORK}/../resources/example/Codificadora ${x}.qdpx`)
  for (const path of arquivos) await t.call('automation_grant', { path })

  // ---- concordância: códigos nos seis textos, atributos nos treze
  const meu = openProjectCoder()
  const todos = [meu, ...(await Promise.all(arquivos.map((p) => fileCoder(p))))]
  const docs = M.matchDocuments(todos)
  const seis = docs.filter((d) => TEXTOS_COMPARADOS.some((x) => guidDe[x] === d.members[meu.id]))
  const codes = M.matchCodes(todos).filter((c) => Object.values(k).includes(c.members[meu.id]))
  t.check('concordância: textos e códigos emparelhados', seis.length === 6 && todos.every((c) => seis.every((d) => d.members[c.id])), `${seis.length} textos, ${codes.length} códigos`)
  const extents = Object.fromEntries(seis.map((d) => [d.key, M.syncExtents(meu, d)]))
  const r = M.computeAgreement({ projects: todos, docs: seis, codes, extents, threshold: 0.5 })
  t.log('CONCORDÂNCIA ' + JSON.stringify(r.overall ?? r.pairs?.map((p) => p.overall ?? p.pooled)).slice(0, 900))
  const { compareAttributes } = await t.module('labiia/agreement/attribute-model')
  const treze = docs.filter((d) => 'B1 B2 B3 B4 B5 C1 C2 C3 C4 C5 C6 C7 C8'.split(' ').some((x) => guidDe[x] === d.members[meu.id]))
  const at = compareAttributes(todos, treze)
  for (const [nome] of ATRIBUTOS_COMPARADOS) {
    const a = at.attributes.find((x) => x.name === nome)
    t.check(`atributo comparado: ${nome}`, a?.compared === 13 && a.pairs.every((p) => p.n === 13), a ? `alfa ${a.alpha?.toFixed(2)}, ${a.divergences.length} divergências, acordo ${a.pairs.map((p) => p.percent?.toFixed(2)).join(' / ')}` : 'não apareceu')
  }

  // ---- mesclar: o que a janela mostra e o que muda ao aceitar só as codificações dela
  const { useMergeReviewStore } = await t.module('stores/merge-review-store')
  await useMergeReviewStore.getState().openCompare(arquivos[0])
  const { diff, error } = useMergeReviewStore.getState()
  t.check('mesclar: a comparação abre', !!diff && !error, error ?? '')
  const dela = (diff?.codings ?? []).filter((c) => !c.coarse).flatMap((c) => (c.onlyTheirs ?? []).map((instance) => ({ sourceGuid: c.sourceGuid, instance })))
  t.check('mesclar: nenhum texto aparece como diferente', diff?.documentText.length === 0, `${diff?.documentText.length}`)
  t.check('mesclar: as codificações dela têm a autoria dela', dela.length > 0 && dela.every((x) => x.instance.creator?.name === 'Codificadora B (IA)'), `${dela.length} só dela`)
  const contar = () => doc.getState().sources.reduce((n, s) => n + s.selections.reduce((m, x) => m + x.codings.length, 0), 0)
  const antes = contar(), fontesAntes = doc.getState().sources.length
  const { applyMerge, emptyApplyPlan } = await t.module('utils/project-diff-apply')
  applyMerge({ ...emptyApplyPlan(), codingsAdd: dela })
  t.check('mesclar: entram só as codificações aceitas', contar() - antes === dela.length && doc.getState().sources.length === fontesAntes, `${antes} → ${contar()}`)

  // ---- dividir um código em dois
  const { applySplit } = await t.module('labiia/split-code/split')
  const { passagesOf } = await t.module('labiia/split-code/passages')
  const lixo = cod.getState().codes.flatMap((c) => [c, ...c.children]).find((c) => c.name === 'Lixo e culpa do morador')
  const trechos = passagesOf(lixo.guid, doc.getState().sources, doc.getState().sourceContents)
  const colunas = [{ id: 'x1', name: 'culpa o morador', color: lixo.color }, { id: 'x2', name: 'recusa a culpa', color: lixo.color }]
  const feito = applySplit({ codeGuid: lixo.guid, columns: colunas, marks: new Map(trechos.map((p, i) => [p.selection.guid, new Set([i % 3 ? 'x1' : 'x2'])])), rest: null, justification: 'Exercício do guia' })
  t.check('dividir: dois subcódigos', !!feito && cod.getState().findCode(lixo.guid).children.length === 2, `${trechos.length} trechos`)

  // ---- repetir codificação: que códigos têm frases que voltam em outros trechos
  const { findRepeats, DEFAULT_OPTIONS } = await t.module('labiia/repeat-coding/find')
  const achados = []
  for (const g of Object.values(k)) {
    const x = await findRepeats(g, doc.getState().sources, doc.getState().sourceContents, { ...DEFAULT_OPTIONS, minWords: 2 })
    const n = (x?.repeats ?? x?.found ?? x?.items ?? []).length
    if (n) achados.push(`${cod.getState().findCode(g).name}: ${n}`)
    else if (x && !achados.formato) achados.formato = Object.keys(x)
  }
  t.log('REPETIR ' + (achados.join(' | ') || `nada; campos ${achados.formato}`))
  t.check('repetir codificação: há o que repetir', achados.length > 0, `${achados.length} códigos`)
}
