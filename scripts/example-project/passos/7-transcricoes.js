// Transcrições de reportagens e memórias em áudio e vídeo. O arquivo leve traz
// só o texto com o tempo; o pacote com mídia traz também o vídeo ou o áudio.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const M = await lerJson('montagem/midias.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const tag = (await t.module('stores/tag-store')).useTagStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const { generateGuid } = await t.module('utils/guid')
  const { setManyValues } = await t.module('labiia/attributes/subjects')
  const { markAsRead } = await t.module('labiia/reading/reading')
  const codigo = codigosPorId(D, cod)
  const cat = (n) => tag.getState().categories.find((c) => c.name === n).guid
  const eu = proj.getState().creatingUserGUID
  const NOME = '8 Transcrições de áudio e vídeo'
  const pasta = doc.getState().folders.find((f) => f.name === NOME)?.guid ?? doc.getState().addFolder(NOME, null)
  const valores = [], novas = {}, guias = []
  for (const x of M) {
    if (doc.getState().sources.some((s) => s.name === x.titulo)) continue
    const guid = doc.getState().addSource(x.titulo, x.texto)
    doc.getState().moveSourceToFolder(guid, pasta)
    guias.push(guid)
    const em = new Date().toISOString()
    novas[guid] = x.trechos.map((a) => {
      const at = x.texto.indexOf(a.q)
      const ini = Array.from(x.texto.slice(0, at)).length
      return { guid: generateGuid(), name: a.q.slice(0, 60), startPosition: ini, endPosition: ini + Array.from(a.q).length, creatingUser: eu, creationDateTime: em, codings: [...new Set(a.codigos)].map((c) => ({ guid: generateGuid(), codeGuid: codigo[c], creatingUser: eu, creationDateTime: em })) }
    })
    memo.getState().addMemo('document', `Memo: ${x.titulo}`, { content: `${x.memo}\n\n${x.aviso}\n\nAutoria: ${x.autoria}.`, sourceGuids: [guid] })
    for (const [k, v] of Object.entries(x.atrib)) if (v) valores.push({ ref: { kind: 'document', sourceGuid: guid }, categoryGuid: cat(k), values: [v] })
  }
  doc.setState((s) => ({ sources: s.sources.map((f) => (novas[f.guid] ? { ...f, selections: novas[f.guid] } : f)) }))
  setManyValues(valores)
  markAsRead(guias)
  const vazios = M.flatMap((x) => x.trechos.flatMap((a) => a.codigos)).filter((c) => !codigo[c])
  t.check('transcrições', guias.length + 0 >= 0 && vazios.length === 0, `${guias.length} novas; ${vazios.join(' ')}`)
  const s = doc.getState()
  const erradas = guias.flatMap((g) => s.sources.find((f) => f.guid === g).selections.filter((x) => !Array.from(s.sourceContents[g]).slice(x.startPosition, x.endPosition).join('').startsWith(x.name)))
  t.check('trechos no lugar', erradas.length === 0, `${erradas.length}`)
  await salvar(t)
}
