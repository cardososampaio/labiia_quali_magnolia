// As análises de códigos, salvas e abertas uma a uma. O texto de cada
// resultado vai para montagem/saidas, para os memos dizerem o que está na tela.
async function spec(t) {
  const D = await lerJson('montagem/dados.json')
  const RESUMOS = await lerJson('matriz/resumos.json')
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const tag = (await t.module('stores/tag-store')).useTagStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const consulta = (await t.module('stores/query-store')).useQueryStore
  const { generateGuid } = await t.module('utils/guid')
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod)
  const pasta = (n) => doc.getState().folders.find((f) => f.name.startsWith(n)).guid
  const cat = (n) => tag.getState().categories.find((c) => c.name === n).guid
  const TEXTOS = [1, 2, 3, 4, 5, 6]
  const em = Object.fromEntries(await Promise.all([[1], [2], TEXTOS].map(async (l) => [l.join(''), await filtrar(t, l.map((n) => pasta(`${n} `)))])))
  // Só os códigos aplicados: as categorias reúnem códigos e não têm trecho próprio.
  const TODOS = D.livro.flatMap((c) => c.codigos.map((x) => k[x.id]))
  // A planilha de Armero fica fora desta tabela: cada respondente viraria uma coluna.
  const semPlanilha = await filtrar(t, [], { sourceGuids: Object.keys(guidDe).filter((id) => /^([ABCDF]\d|E1)$/.test(id)).map((id) => guidDe[id]) })
  const l = (s) => s.split(' ').map((x) => k[x])
  const PASTAS = ['1 ', '2 ', '3 ', '4 ', '5 ', '6 '].map(pasta)
  const porTipo = [{ kind: 'category', categoryGuid: cat('Tipo de fonte') }]
  const porPapel = [{ kind: 'caseCategory', categoryGuid: cat('Papel') }]

  const linhas = [...'12345'].map((n) => ({ kind: 'doc', sourceGuid: guidDe[`A${n}`] })).concat([...'12345'].map((n) => ({ kind: 'doc', sourceGuid: guidDe[`B${n}`] })), [{ kind: 'folder', folderGuid: pasta('3 ') }, { kind: 'folder', folderGuid: pasta('6 ') }])
  const chave = (r) => (r === 'C' ? `folder:${pasta('3 ')}` : r === 'F' ? `folder:${pasta('6 ')}` : `doc:${guidDe[r]}`)
  const summaries = Object.fromEntries(Object.entries(RESUMOS).map(([x, v]) => { const [r, c] = x.split('|'); return [`${chave(r)}|${k[c]}`, v] }))

  const LISTA = [
    ['codes-in-documents', 'Que códigos aparecem em cada conjunto de textos', { codeGuids: TODOS, docFilter: semPlanilha, groupBy: PASTAS.map((folderGuid) => ({ kind: 'folder', folderGuid })) }],
    ['code-frequencies', 'Quanto de cada fala trata do assunto, por papel', { codeGuids: l('e1 e2 e5 e6 e7 a1 a2 h3 r5 r6 d1 d2 d4 s1 s2'), docFilter: em[1], groupBy: porPapel }],
    ['code-cooccurrences', 'Assuntos e a resposta do Estado', { rowCodeGuids: l('v1 v4 p1 p3 s1 s5 c2 c4 k1 r3 r5 r7'), colCodeGuids: l('e1 e2 e3 e5 e6 e7 a1 a2 h3 d1 d2 d4'), docFilter: em[123456] }],
    ['code-orders', 'O que vem antes e depois nas memórias', { codeGuids: l('v1 v2 v5 s1 m1 m2 c2 k1 e1 e2'), docFilter: em[2], groupBy: [] }],
    ['framework-matrix', 'Matriz: prever, proteger-se e responder', { rows: linhas, codeGuids: l('m2 c2 k1 e1 a1 r5 d1'), summaries, collapsed: linhas.slice(-2).map((x) => `folder:${x.folderGuid}`) }],
    ['coding-clusters', 'Códigos que andam juntos', { docFilter: em[123456], target: 'codes', unit: 'document', measure: 'cosine', linkage: 'average', selectedCodes: [], includeSubcodes: true, expandSurveyRespondents: true, minReferences: 10, groupCount: 6, view: 'tree' }],
    ['coding-clusters', 'Textos parecidos pelo que tratam', { docFilter: em[123456], target: 'documents', unit: 'document', measure: 'cosine', linkage: 'average', selectedCodes: [], includeSubcodes: true, expandSurveyRespondents: false, minReferences: 1, groupCount: 4, view: 'tree' }],
    ['new-codes', 'Quando deixaram de surgir códigos novos', { docFilter: em[123456] }],
    ['results-in-documents', 'Onde estão os resultados das consultas', { queryGuids: consulta.getState().savedQueries.map((q) => q.guid), groupBy: PASTAS.map((folderGuid) => ({ kind: 'folder', folderGuid })) }],
    ['word-frequencies', 'Palavras das memórias de moradores', { docFilter: em[2], groupBy: [], textSource: 'documents', codeGuids: [], includeSubcodes: true, queryGuids: [], includeWords: '', wordCount: 60 }],
    ['word-frequencies', 'Palavras dos trechos sobre abandono e demora', { docFilter: em[123456], groupBy: [], textSource: 'coded', codeGuids: [k.e1], includeSubcodes: true, queryGuids: [], includeWords: '', wordCount: 40 }],
    ['word-combinations', 'O que acompanha “água” nas memórias', { docFilter: em[2], textSource: 'documents', codeGuids: [], includeSubcodes: true, queryGuids: [], includeWords: '', view: 'associations', phraseLength: 2, phraseDisplay: 'list', minCount: 2, focusWord: 'água', minTogether: 3 }],
    ['word-combinations', 'Expressões repetidas nas audiências', { docFilter: em[1], textSource: 'documents', codeGuids: [], includeSubcodes: true, queryGuids: [], includeWords: '', view: 'phrases', phraseLength: 3, phraseDisplay: 'list', minCount: 8, focusWord: '', minTogether: 3 }]
  ]
  const { stopWordsText } = await t.module('components/Analysis/stop-words')
  for (const [, , c] of LISTA) if ('includeWords' in c) c.excludeWords = `${stopWordsText('pt-BR')}, por, eh, aí, né, aqui`
  const agora = new Date().toISOString()
  const novas = LISTA.map(([toolType, name, config]) => ({ guid: generateGuid(), toolType, name, config, createdDateTime: agora }))
  const nomes = new Set(novas.map((a) => a.name))
  proj.getState().setSavedAnalyses([...(proj.getState().savedAnalyses ?? []).filter((a) => !nomes.has(a.name)), ...novas])
  await abrirCada(t, novas.map((a) => a.name))
  await salvar(t)
}
