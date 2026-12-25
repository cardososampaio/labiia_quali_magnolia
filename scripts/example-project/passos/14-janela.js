// Usa a tela "Projeto de exemplo" como a pessoa usaria: abre a cópia, muda,
// salva, volta a ela, pede outra e, com ABRIR=baixar, baixa a versão com mídia,
// cancela e retoma. Grava em Documentos/labiia_quali: rode sem nada lá.
async function spec(t) {
  const proj = (await t.module('stores/project-store')).useProjectStore
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const { openExampleProject } = await import(`${location.origin}/labiia/example-project/ExampleProjectDialog.tsx`)
  const plano = (l) => l.flatMap((c) => [c, ...plano(c.children ?? [])])
  const codigos = () => plano(cod.getState().codes)
  const caminho = () => proj.getState().filePath ?? ''
  const janela = () => document.querySelector('.modal[aria-label="Projeto de exemplo"]')
  const botao = (texto) => [...(janela()?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim().startsWith(texto) && !b.disabled)
  const status = () => window.__TAURI_INTERNALS__.invoke('labiia_example_status')
  const abrir = async (texto) => {
    openExampleProject()
    const b = await t.until(() => botao(texto), 15000, 100)
    if (!b) { t.check(`botão ${texto}`, false, janela()?.innerText.slice(0, 400)); return '' }
    t.log(`TELA ${janela().innerText.replace(/\s+/g, ' ')}`)
    await t.sleep(1500)
    const antes = caminho(), inicio = Date.now()
    b.click()
    const certo = texto.startsWith('Continuar') ? () => doc.getState().sources.length > 50 : () => caminho() !== antes && doc.getState().sources.length > 50
    await t.until(certo, 60000, 200)
    await aberto(t)
    t.log(`TEMPO ${texto}: ${((Date.now() - inicio) / 1000).toFixed(1)} s`)
    return caminho()
  }
  if (!window.__ABRIR) {
    const s = await status()
    t.check('o exemplo veio com o programa e ainda não há cópia', s.packaged && !s.copy, JSON.stringify(s))
    const um = await abrir('Abrir projeto de exemplo')
    t.check('abre a cópia em Documentos', /Documen.*labiia_quali.*Viver e governar o risco\.qdpx$/.test(um), um)
    t.check('com fontes e códigos', doc.getState().sources.length === 60 && codigos().length > 60, `${doc.getState().sources.length} fontes, ${codigos().length} códigos`)
    t.check('sem aviso de em uso nem de só leitura', !document.querySelector('.modal-overlay') && !proj.getState().readOnly, document.querySelector('.modal-overlay')?.innerText.slice(0, 200) ?? '')
    t.check('começa pela leitura de abertura', /pergunta/i.test(document.querySelector('.note-editor, .ProseMirror, [contenteditable]')?.innerText ?? document.body.innerText) && doc.getState().sources.find((x) => x.guid === doc.getState().viewedDocumentGuid)?.formatData?.title === '1 Comece por aqui')
    const c = codigos().find((x) => x.name === 'Morar onde dá para pagar')
    cod.getState().setCodeDescription(c.guid, 'mudança da pessoa')
    t.log('GRAVA EM OUTRO ARQUIVO') // a cópia em Documentos, e não o projeto de montagem
    await salvar(t)
    t.log('PASTA ' + JSON.stringify(await status()))
    const de = await abrir('Começar outra cópia')
    t.check('outra cópia, com número', / \(2\)\.qdpx$/.test(de), de)
    t.check('a nova está como veio', !codigos().some((x) => x.description === 'mudança da pessoa'))
    await window.api.sendWelcomeAction(`open-recent:${um}`)
    await t.until(() => caminho() === um, 60000, 200)
    await aberto(t)
    t.check('a primeira guarda a mudança', codigos().some((x) => x.description === 'mudança da pessoa'))
    return
  }
  openExampleProject()
  const b = await t.until(() => botao('Baixar'), 15000, 100)
  if (!b) { t.check('botão de baixar', false, janela()?.innerText.slice(0, 500)); return }
  t.log(`TELA ${janela().innerText.replace(/\s+/g, ' ')}`)
  b.click()
  const barra = () => janela()?.querySelector('progress')
  t.check('mostra o andamento', !!(await t.until(() => barra()?.value > 5e6, 30000, 50)), `${barra()?.value}`)
  const parou = barra()?.value
  botao('Cancelar').click()
  t.check('cancelar volta ao botão de baixar, sem erro', !!(await t.until(() => botao('Baixar'), 15000, 100)) && !janela().querySelector('[role=alert]'), `parou em ${parou}`)
  t.check('cancelado não vira cópia', !(await status()).media.copy)
  botao('Baixar').click()
  const primeiro = await t.until(() => barra()?.value > 0 && barra().value, 30000, 20)
  t.check('retoma de onde parou', primeiro >= parou, `${primeiro}`)
  t.check('baixa até o fim', !!(await t.until(() => botao('Abrir'), 60000, 200)) , JSON.stringify((await status()).media))
  await t.until(() => [...janela().querySelectorAll('button')].some((x) => /vídeos/.test(x.textContent)), 10000, 200)
  const abre = [...janela().querySelectorAll('button')].filter((x) => /vídeo/i.test(x.textContent)).pop()
  t.log(`ABRE ${abre?.textContent}`)
  abre.click()
  await t.until(() => /com vídeos/.test(caminho()) && doc.getState().sources.length > 50, 60000, 200)
  await aberto(t)
  t.check('abre a versão com gravações', doc.getState().sources.filter((x) => ['audio', 'video'].includes(x.sourceType)).length === 9, caminho())
}
