// Conferência de licenças: o relatório de Belém fica só com o texto, que é o que
// ele autoriza reproduzir; sai a entrevista cuja autorização não dá para
// comprovar; e os mapas citam quem os publicou.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const I = await lerJson('montagem/imagens.json')
  const M = await lerJson('montagem/midias.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const guid = fontesPorId(doc).D3
  const texto = doc.getState().sourceContents[guid]
  const path = `${WORK}/montagem/fontes/${D.fontes.find((f) => f.id === 'D3').nome}`
  await t.call('automation_grant', { path })
  const [novo] = await window.api.readTextFiles([path])
  t.check('texto do relatório de Belém igual', novo?.content === texto, `${novo?.content?.length} e ${texto.length}`)
  if (novo?.content !== texto) return
  doc.getState().reattachSourceBinary(guid, novo.formatting, novo.content)

  // Documentos de áudio e vídeo que não estão mais na lista.
  const fica = new Set(M.map((x) => x.titulo))
  for (const s of doc.getState().sources.filter((s) => /^G\d /.test(s.name) && !fica.has(s.name))) {
    for (const m of memo.getState().memos.filter((m) => m.sourceGuids?.includes(s.guid))) memo.getState().removeMemo(m.guid)
    doc.getState().removeSource(s.guid)
    t.log(`retirado: ${s.name}`)
  }
  for (const x of I) {
    const m = memo.getState().memos.find((m) => m.title === `Memo: ${x.titulo}`)
    if (!m) { t.check(`memo de ${x.titulo}`, false); continue }
    const certo = `${x.memo}\n\nAutoria: ${x.autor}. Licença: ${x.licenca}. Alteração: ${x.alteracao}\n${x.pagina}`
    if (m.content !== certo) memo.getState().updateMemo({ ...m, content: certo })
  }
  t.check('sem documento sem lista', doc.getState().sources.filter((s) => /^G\d /.test(s.name)).every((s) => fica.has(s.name)))
  await salvar(t)
}
