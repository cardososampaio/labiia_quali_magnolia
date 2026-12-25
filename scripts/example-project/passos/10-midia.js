// Só no pacote com mídia: cada transcrição ganha o seu vídeo ou áudio, no mesmo
// documento, e os trechos já codificados passam a ter lugar na linha do tempo.
// Os depoimentos das audiências entram como gravações para ouvir, sem códigos:
// o texto deles já está codificado na audiência, e codificar de novo contaria
// cada trecho duas vezes.
async function spec(t) {
  const M = await lerJson('montagem/midias.json')
  const H = await lerJson('montagem/depoimentos.json')
  await assumir(t)
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const tag = (await t.module('stores/tag-store')).useTagStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const { sourceTypeFromExtension } = await t.module('utils/format-registry')
  const { setManyValues } = await t.module('labiia/attributes/subjects')
  const { markAsRead } = await t.module('labiia/reading/reading')
  const { deriveVideoTimeRange } = await t.module('components/DocumentViewer/video-time-utils')
  const tempos = (texto) => Object.fromEntries(texto.split('\n').flatMap((l, i) => {
    const m = /^\[(\d\d):(\d\d):(\d\d)\]/.exec(l)
    return m ? [[String(i), +m[1] * 3600 + +m[2] * 60 + +m[3]]] : []
  }))
  const le = async (arquivo) => {
    const path = `${WORK}/midia/pronto/${arquivo}`
    await t.call('automation_grant', { path })
    const [x] = await window.api.readTextFiles([path])
    t.check(`leu ${arquivo}`, !!x && !x.error, x?.error || JSON.stringify(x?.formatting).slice(0, 160))
    return x && { tipo: sourceTypeFromExtension(x.extension), formato: x.formatting }
  }
  for (const m of M) {
    const s = doc.getState().sources.find((x) => x.name === m.titulo)
    if (!s) { t.check(m.titulo, false, 'não está no projeto'); continue }
    if (s.sourceType === 'video' || s.sourceType === 'audio') continue
    const x = await le(m.id === 'G4' ? 'G4.mp3' : `${m.id}.mp4`)
    if (!x) return
    const lineTimes = tempos(m.texto)
    doc.setState((st) => ({ sources: st.sources.map((f) => f.guid !== s.guid ? f : {
      ...f, sourceType: x.tipo, formatData: { ...x.formato, lineTimes },
      selections: x.tipo !== 'video' ? f.selections : f.selections.map((sel) => ({ ...sel, timeRange: deriveVideoTimeRange(m.texto, sel.startPosition, sel.endPosition, lineTimes) }))
    }) }))
  }
  const NOME = '9 Depoimentos em áudio'
  const pasta = doc.getState().folders.find((f) => f.name === NOME)?.guid ?? doc.getState().addFolder(NOME, null)
  const cat = (n) => tag.getState().categories.find((c) => c.name === n).guid
  const valores = [], novos = []
  for (const h of H) {
    if (doc.getState().sources.some((s) => s.name === h.titulo)) continue
    const x = await le(`${h.id}.mp3`)
    if (!x) return
    const guid = doc.getState().addSource(h.titulo, h.texto, x.tipo, { ...x.formato, lineTimes: tempos(h.texto) })
    doc.getState().moveSourceToFolder(guid, pasta)
    memo.getState().addMemo('document', `Memo: ${h.titulo}`, { content: h.memo, sourceGuids: [guid] })
    for (const [k, v] of Object.entries(h.atrib)) if (v) valores.push({ ref: { kind: 'document', sourceGuid: guid }, categoryGuid: cat(k), values: [v] })
    novos.push(guid)
  }
  setManyValues(valores)
  markAsRead(novos)
  // O caderno de abertura diz que as gravações vêm à parte: aqui elas estão.
  const inicio = doc.getState().sources.find((x) => x.sourceType === 'note' && x.formatData?.title === '1 Comece por aqui')
  if (inicio) {
    const antes = doc.getState().sourceContents[inicio.guid]
    const depois = antes.replace(/\*\*Vídeos e áudios\.\*\* [^\n]*/, '**Vídeos e áudios.** Esta é a versão com as gravações. Dois vídeos e um programa de rádio estão na pasta *8 Transcrições de áudio e vídeo*, já codificados. Seis depoimentos das audiências estão em *9 Depoimentos em áudio*. Clique no tempo de uma linha para ouvir.')
    t.check('caderno de abertura fala das gravações', depois !== antes)
    doc.getState().updateSourceContent(inicio.guid, depois)
  }
  const midias = doc.getState().sources.filter((s) => s.sourceType === 'video' || s.sourceType === 'audio')
  t.check('gravações com transcrição e tempo', midias.length === M.length + H.length && midias.every((s) => Object.keys(s.formatData.lineTimes).length > 1), `${midias.length}`)
  await salvar(t)
}
