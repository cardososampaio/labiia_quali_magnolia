// A cópia do projeto como uma das outras codificadoras o deixou: os mesmos
// códigos e, nos seis textos comparados, só os trechos que ela marcou, sem ver
// os outros. Os treze textos B e C trazem a classificação dela nos três
// atributos comparados; os que ela não codificou ficam sem trecho algum.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const T = (await lerJson('montagem/codificadoras.json'))[window.__CODIFICADORA]
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  await assumir(t)
  const { deleteRecords } = await t.module('labiia/records/edit')
  const { useLabiiaState } = await t.module('labiia/state/store')
  const { generateGuid } = await t.module('utils/guid')
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod), achar = localizador(D, guidDe, doc)
  // Cada leitura tem autoria própria: ao comparar ou mesclar, dá para saber quem marcou o quê.
  const eu = generateGuid()
  proj.setState((p) => ({ users: [...p.users, { guid: eu, name: `Codificadora ${window.__CODIFICADORA} (IA)` }], creatingUserGUID: eu }))
  const CLASSES = await lerJson(`codif/atrib/${window.__CODIFICADORA}.json`)
  const classificados = Object.keys(CLASSES)
  const manter = new Set([...TEXTOS_COMPARADOS, ...classificados].map((x) => guidDe[x]))
  const novas = {}, perdidos = []
  for (const x of TEXTOS_COMPARADOS) for (const m of T[x]) {
    const a = achar(x, m.p, m.q)
    if (!a) { perdidos.push(`${x} p${m.p}`); continue }
    ;(novas[guidDe[x]] ??= []).push({ guid: generateGuid(), name: a.text.slice(0, 60), startPosition: a.start, endPosition: a.end, creatingUser: eu, creationDateTime: '2026-12-25T03:30:00.000Z', codings: m.c.map((c) => ({ guid: generateGuid(), codeGuid: k[c], creatingUser: eu, creationDateTime: '2026-12-25T03:30:00.000Z' })) })
  }
  t.check('todo trecho dela está no texto', perdidos.length === 0, perdidos.join(', '))
  deleteRecords((useLabiiaState.getState().data.records ?? []).map((r) => r.guid))
  for (const m of [...memo.getState().memos]) memo.getState().removeMemo(m.guid)
  for (const s of doc.getState().sources.filter((s) => !manter.has(s.guid))) doc.getState().removeSource(s.guid)
  doc.setState((s) => ({ sources: s.sources.map((f) => ({ ...f, selections: (novas[f.guid] ?? []).sort((a, b) => a.startPosition - b.startPosition) })) }))
  const { saveAttribute } = await t.module('labiia/attributes/attribute-grid-actions')
  const { setManyValues } = await t.module('labiia/attributes/subjects')
  for (const [name, campo, type, options] of ATRIBUTOS_COMPARADOS) {
    const r = saveAttribute(undefined, { name, type, many: false, options, yes: 'Sim', no: 'Não', description: '', appliesTo: ['document'] }, 'pt-BR')
    t.check(`atributo ${name}`, !!r.guid, JSON.stringify(r))
    setManyValues(classificados.map((x) => ({ ref: { kind: 'document', sourceGuid: guidDe[x] }, categoryGuid: r.guid, values: [CLASSES[x][campo][0]] })))
  }
  const s = doc.getState().sources
  t.check('só os textos comparados', s.length === manter.size, `${s.length} textos, ${s.reduce((n, x) => n + x.selections.length, 0)} trechos`)
  await salvar(t)
}
