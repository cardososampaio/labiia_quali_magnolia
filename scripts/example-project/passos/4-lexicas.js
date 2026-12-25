// As análises léxicas, rodadas na própria tela da análise. Quem já tem
// resultado é pulado: se o passo parar no meio, basta repeti-lo.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const abas = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const registro = (await t.module('stores/tool-save-registry')).useToolSaveRegistry
  const { makeAnalysisTabId } = await t.module('utils/tab-ids')
  const { generateGuid } = await t.module('utils/guid')
  const k = codigosPorId(D, cod)
  const pasta = (n) => doc.getState().folders.find((f) => f.name.startsWith(n)).guid
  const em = (...n) => filtrar(t, n.map((x) => pasta(`${x} `)))
  const PT = [1, 2, 3, 4], semNomes = { source: 'documents', ignoreLabels: true }
  const so = { ...semNomes, participantsOnly: true }
  const { setCorpusPreparation } = await t.module('labiia/corpus-prep-store')
  // ---- preparo do corpus: vale só nas análises que o pedem
  setCorpusPreparation({
    enabled: true, plurals: { enabled: true, excluded: [] },
    variants: { enabled: true, groups: [{ canonical: 'está', variants: ['tá'] }, { canonical: 'para', variants: ['pra'] }, { canonical: 'você', variants: ['cê'] }] },
    equivalences: { enabled: true, pairs: [{ from: 'alagamento', to: 'enchente' }, { from: 'inundação', to: 'enchente' }] },
    expressions: { enabled: true, items: ['defesa civil', 'poder público', 'área de risco', 'áreas de risco', 'mudanças climáticas', 'políticas públicas', 'saúde mental', 'direitos humanos', 'racismo ambiental', 'rio grande do sul'] }
  })
  const LISTA = [
    ['wordcloud', 'Nuvem: palavras das memórias', { docFilter: await em(2), ...so, params: { max_words: 120, min_freq: 4 } }],
    ['word-tree', 'Word Tree: o que se diz da chuva', { docFilter: await em(2), ...so, params: { keyword: 'chuva' } }],
    ['bigrams', 'Bigramas: audiências', { docFilter: await em(1), ...semNomes, params: { min_freq: 6, top_edges: 90 } }],
    ['trigrams', 'Trigramas: audiências', { docFilter: await em(1), ...semNomes, params: { min_freq: 4, top_edges: 70 } }],
    ['chd', 'CHD: mundos de vocabulário em português', { docFilter: await em(...PT), ...semNomes, params: { n_classes: 6, min_freq: 5 } }],
    ['similitude', 'Similitude: memórias de moradores', { docFilter: await em(2), ...so, params: { max_words: 80, min_freq: 8, detect_communities: true, show_halo: true } }],
    ['network-text', 'Rede textual: audiências', { docFilter: await em(1), ...semNomes, params: {} }],
    ['thematic-map', 'Mapa temático: textos em português', { docFilter: await em(...PT), ...semNomes, params: { min_freq: 10 } }],
    ['lda', 'LDA: temas por pessoa nas audiências', { docFilter: await em(1), ...so, unit: 'case-in-document', params: { k: 7, min_freq: 4 } }],
    ['yake', 'YAKE: expressões-chave das audiências', { docFilter: await em(1), ...semNomes, params: { top_n: 60, min_tokens: 2, min_freq: 3 } }],
    ['keyword-associations', 'Associações: risco, chuva, casa, água, governo e barreira', { docFilter: await em(...PT), ...semNomes, params: { focal_terms: 'risco, chuva, casa, água, governo, barreira' } }],
    ['sentiment', 'Sentimento: um texto por categoria do livro', { docFilter: await em(1, 2, 3, 4), source: 'codes', codeGuids: D.livro.map((c) => k[c.nome]), includeSubcodes: true, params: {} }],
    ['emotions', 'Emoções: memórias de moradores', { docFilter: await em(2), ...so, params: {} }],
    ['chd', 'CHD em inglês: Uganda e Malaui', { docFilter: await em(6), ...so, language: 'en', params: { n_classes: 4, min_freq: 4 } }],
    ['similitude', 'Similitude em inglês: Uganda e Malaui', { docFilter: await em(6), ...so, language: 'en', params: { max_words: 60, min_freq: 10 } }],
    ['wordcloud', 'Nuvem em espanhol: Armero', { docFilter: await em(5), ...semNomes, language: 'es', params: { min_freq: 2, max_words: 80 } }],
    ['chd', 'CHD só das memórias', { docFilter: await em(2), ...so, params: { n_classes: 5, min_freq: 4 } }],
    ['wordcloud', 'Nuvem: só os trechos sobre medo', { docFilter: await em(...PT), source: 'codes', codeGuids: [k.s1], params: { max_words: 80, min_freq: 3 } }],
    // Esta usa o que está em Preparar corpus: expressões inteiras, plurais e formas da fala reunidas.
    ['similitude', 'Similitude: audiências, com o corpus preparado', { docFilter: await em(1), ...semNomes, usePreparation: true, params: { max_words: 60, min_freq: 30, detect_communities: true, show_halo: true } }]
  ]
  const fechar = (id) => { doc.getState().closeTab(id); abas.getState().remove(id) }
  const guidDoNome = (n) => proj.getState().savedAnalyses.find((a) => a.name === n)
  const falta = LISTA.filter(([, n]) => !guidDoNome(n)?.config.result)
  t.log(`a rodar: ${falta.length} de ${LISTA.length}`)
  const fim = Date.now() + 1000 * (window.__LIMITE ?? 480)
  for (const [id, nome, c] of falta) {
    if (Date.now() > fim) { t.log('continua na próxima vez'); break }
    let a = guidDoNome(nome)
    const config = { language: 'pt', includeSubcodes: true, codeGuids: [], usePreparation: false, tableUnits: {}, ...c }
    if (!a) {
      a = { guid: generateGuid(), toolType: `lexical-${id}`, name: nome, config, createdDateTime: new Date().toISOString() }
      proj.getState().setSavedAnalyses([...proj.getState().savedAnalyses, a])
    }
    const aba = makeAnalysisTabId(a.toolType, a.guid)
    abas.getState().add(aba, { toolType: a.toolType, savedAnalysisGuid: a.guid, title: nome, config: { ...config, guid: a.guid, name: nome }, poppedOut: false })
    doc.getState().openToolTab(aba)
    const painel = () => [...document.querySelectorAll('.lex-tab')].find(t.visible)
    const botao = await t.until(() => { const b = painel()?.querySelector('.lex-run'); return b && !b.disabled ? b : null }, 60000)
    if (!botao) { t.check(`${nome}: pode rodar`, false, painel()?.innerText.slice(0, 500)); fechar(aba); continue }
    const ini = Date.now()
    t.press(botao)
    await t.sleep(1500)
    await t.until(() => painel()?.querySelector('.lex-run-error') || (!painel()?.querySelector('.lex-run')?.disabled && painel()?.querySelector('.lex-result, .lex-result-view, [class*="lex-result"]')), 400000, 500)
    const erro = painel()?.querySelector('.lex-run-error')?.innerText
    if (erro) { t.check(nome, false, erro.slice(0, 400)); fechar(aba); continue }
    registro.getState().invokeSave(aba)
    await t.sleep(800)
    const r = guidDoNome(nome).config.result
    t.check(nome, !!r, `${Math.round((Date.now() - ini) / 1000)} s; arquivos ${r?.files?.length ?? 0}`)
    t.log(`RESUMO ${nome} :: ${JSON.stringify(r?.summary ?? {}).slice(0, 2500)} :: ${JSON.stringify(r?.corpus ?? {}).slice(0, 400)}`)
    fechar(aba)
    await salvar(t)
  }
}
