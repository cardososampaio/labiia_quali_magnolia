// Troca, na definição de cada código, a sigla do livro de trabalho pelo nome do código.
// Vale para o projeto e para as cópias das outras codificadoras, que levam o mesmo livro.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const cod = (await t.module('stores/code-store')).useCodeStore
  const todos = (l) => l.flatMap((c) => [c, ...todos(c.children ?? [])])
  await assumir(t)
  t.check('livro inteiro', todos(cod.getState().codes).length >= 69, `${todos(cod.getState().codes).length} códigos`)
  let trocados = 0
  for (const c of todos(cod.getState().codes)) {
    const novo = porNome(D, c.description ?? '')
    if (novo !== (c.description ?? '')) { cod.getState().setCodeDescription(c.guid, novo); trocados++ }
  }
  const restam = todos(cod.getState().codes).filter((c) => (c.description ?? '').match(REMISSAO)?.some((m) => D.livro.some((x) => x.codigos.some((y) => m.endsWith(' ' + y.id)))))
  t.check('nenhuma definição cita sigla', restam.length === 0, `${trocados} trocadas; restam ${restam.map((c) => c.name).join(', ')}`)
  await salvar(t)
  // A cópia de uma codificadora sai pronta daqui: fica livre, para abrir sem o aviso de "em uso".
  if (!window.__CODIFICADORA) return
  const proj = (await t.module('stores/project-store')).useProjectStore
  const r = await window.api.checkInProject(proj.getState().filePath, (await t.module('stores/preferences-store')).usePreferencesStore.getState().userName.trim())
  t.check('cópia liberada', !!r.ok, JSON.stringify(r))
}
