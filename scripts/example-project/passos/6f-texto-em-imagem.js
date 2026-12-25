// Usa a janela "Reconhecer texto…" como a pessoa usaria: baixa o idioma na
// primeira vez, lê uma área da foto, corrige e cria o documento. Com ABRIR=ver,
// só mostra o que foi lido, sem corrigir nem salvar.
async function spec(t) {
  const LEITURAS = await lerJson('montagem/texto-em-imagem.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const memo = (await t.module('stores/memo-store')).useMemoStore
  const pendente = (await t.module('stores/pending-selection-store')).usePendingSelectionStore
  const { openOcr } = await t.module('labiia/ocr/store')
  const janela = () => document.querySelector('.labiia-ocr')
  const botao = (texto) => [...(janela()?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === texto && !b.disabled)
  for (const x of LEITURAS) {
    const foto = doc.getState().sources.find((s) => s.name.startsWith(`${x.id} `) && s.sourceType === 'image')
    if (doc.getState().sources.some((s) => s.name === `${foto.name} (texto reconhecido)`)) { t.log(`JÁ LIDA ${foto.name}`); continue }
    const [px, py, width, height] = x.area
    pendente.setState({ selection: { kind: 'region', sourceGuid: foto.guid, pdfRegion: { page: 1, x: px, y: py, width, height } } })
    openOcr(foto.guid)
    pendente.setState({ selection: null })
    const comecar = await t.until(() => botao('Baixar e reconhecer') ?? botao('Reconhecer'), 20000, 200)
    if (!comecar) { t.check(`${x.id}: a janela abriu`, false, janela()?.innerText.slice(0, 400)); return }
    t.log(`TELA ${janela().innerText.replace(/\s+/g, ' ')}`)
    await t.sleep(800)
    ;(botao('Baixar e reconhecer') ?? botao('Reconhecer')).click()
    const caixa = await t.until(() => janela()?.querySelector('textarea') ?? (janela()?.querySelector('[role=alert]') ? 'erro' : null), 90000, 200)
    if (!caixa || caixa === 'erro') { t.check(`${x.id}: leu`, false, janela()?.innerText.slice(0, 400)); return }
    t.log(`LIDO ${x.id} :: ${JSON.stringify(caixa.value)} :: duvidosas ${JSON.stringify([...janela().querySelectorAll('.ocr-backdrop mark')].map((m) => m.textContent))}`)
    await t.sleep(window.__ABRIR === 'ver' ? 6000 : 800)
    if (window.__ABRIR === 'ver') { janela().querySelector('textarea').blur(); (await t.module('labiia/ocr/store')).closeOcr(); await t.sleep(500); continue }
    if (x.corrigido) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(caixa, x.corrigido)
      caixa.dispatchEvent(new Event('input', { bubbles: true }))
      await t.sleep(300)
      ;[...janela().querySelectorAll('.ocr-check')].find((l) => l.textContent.includes('Conferi esta página')).querySelector('input').click()
      await t.sleep(300)
    }
    botao('Criar documento de texto').click()
    const novo = await t.until(() => doc.getState().sources.find((s) => s.name === `${foto.name} (texto reconhecido)`), 15000, 200)
    t.check(`${x.id}: documento criado`, !!novo)
    const texto = doc.getState().sourceContents[novo.guid]
    t.log(`TEXTO ${JSON.stringify(texto)}`)
    t.check(`${x.id}: diz se foi conferido`, texto.includes('não conferida') === !x.corrigido)
    memo.getState().addMemo('document', `Memo: ${novo.name}`, { content: x.memo, sourceGuids: [novo.guid] })
  }
  if (window.__ABRIR !== 'ver') await salvar(t)
}
