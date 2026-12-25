// Fotos e mapas: cada código fica numa área da imagem, e o memo diz só o que
// se vê, de onde veio e o que foi alterado.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const I = await lerJson('montagem/imagens.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const tag = (await t.module('stores/tag-store')).useTagStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const { generateGuid } = await t.module('utils/guid')
  const { setManyValues } = await t.module('labiia/attributes/subjects')
  const codigo = codigosPorId(D, cod)
  const cat = (n) => tag.getState().categories.find((c) => c.name === n).guid
  const eu = proj.getState().creatingUserGUID
  const pasta = doc.getState().addFolder('7 Fotos e mapas', null)
  const valores = [], novas = {}
  for (const x of I) {
    const path = `${WORK}/montagem/imagens/${x.arquivo}`
    await t.call('automation_grant', { path })
    const [lido] = await window.api.readTextFiles([path])
    if (!lido || lido.error) { t.check(`leu ${x.arquivo}`, false, lido?.error); continue }
    const guid = doc.getState().addSource(x.titulo, lido.content, 'image', lido.formatting)
    doc.getState().moveSourceToFolder(guid, pasta)
    const em = new Date().toISOString()
    novas[guid] = x.areas.map((a, i) => ({
      guid: generateGuid(), name: `Área ${i + 1}`, startPosition: 0, endPosition: 0, creatingUser: eu, creationDateTime: em,
      pdfRegion: { page: 1, x: a.r[0], y: a.r[1], width: a.r[2], height: a.r[3] },
      codings: a.c.map((c) => ({ guid: generateGuid(), codeGuid: codigo[c], creatingUser: eu, creationDateTime: em }))
    }))
    memo.getState().addMemo('document', `Memo: ${x.titulo}`, { content: `${x.memo}\n\nAutoria: ${x.autor}. Licença: ${x.licenca}. Alteração: ${x.alteracao}\n${x.pagina}`, sourceGuids: [guid] })
    for (const [n, v] of [['Tipo de fonte', /^I\d\d Mapa/.test(x.titulo) ? 'Mapa de moradores' : 'Fotografia'], ['País', 'Brasil'], ['Lugar', x.lugar], ['Data do registro', x.data]]) valores.push({ ref: { kind: 'document', sourceGuid: guid }, categoryGuid: cat(n), values: [v] })
  }
  doc.setState((s) => ({ sources: s.sources.map((f) => (novas[f.guid] ? { ...f, selections: novas[f.guid] } : f)) }))
  setManyValues(valores)
  t.check('imagens', Object.keys(novas).length === I.length, `${Object.keys(novas).length}`)
  await salvar(t)
}
