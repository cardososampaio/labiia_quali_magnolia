// Abre todas as análises salvas, uma a uma, como quem recebe o projeto: serve
// para conferir o arquivo pronto, com dados novos, sem salvar nada.
async function spec(t) {
  const proj = (await t.module('stores/project-store')).useProjectStore
  const nomes = proj.getState().savedAnalyses.map((a) => a.name).filter((n) => new RegExp(window.__ABRIR || '.').test(n))
  t.check('há análises', nomes.length > 0, `${nomes.length}`)
  await abrirCada(t, nomes, 3000)
}
