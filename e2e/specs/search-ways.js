// The ways of searching beyond exact text, from the query to what it finds,
// with the dictionaries read by the helper.

async function spec(t) {
  const queries = (await t.module('stores/query-store')).useQueryStore
  const docs = (await t.module('stores/document-store')).useDocumentStore
  docs.getState().addSource('Formas.txt', 'Ela fez a prova. Eles fizeram a ação na escola.\nA escolaridade importa. She went home; he goes too.\nEl niño fue a la escuela.', 'text')
  const forms = (language, word) => window.api.lexical.forms(language, word)
  const found = async (cond) => {
    queries.getState().setComplexQuery({ documentFilter: {}, codeCondition: { type: 'text', ...cond } })
    await t.until(() => { const s = queries.getState(); return s.isActive && !s.isLoading })
    return [...new Set(queries.getState().results.map((r) => r.matchedForm.toLowerCase()))].sort()
  }
  const has = (list, ...words) => words.every((w) => list.includes(w))

  const wild = await found({ searchText: 'escol*', mode: 'wildcard' })
  t.check('escol* finds the words that start so', has(wild, 'escola', 'escolaridade'), wild.join(', '))
  const plain = await found({ searchText: 'acao', foldAccents: true })
  t.check('acao finds ação', has(plain, 'ação'), plain.join(', '))

  for (const [language, word, ...expected] of [['pt', 'fazer', 'fez', 'fizeram'], ['en', 'go', 'went', 'goes'], ['es', 'ir', 'fue']]) {
    const start = performance.now()
    const looked = await forms(language, word)
    t.log(`${word}: ${looked.forms.length} forms in ${Math.round(performance.now() - start)} ms`)
    const hits = await found({ searchText: word, mode: 'lemma', language, forms: looked.forms })
    t.check(`the inflections of "${word}" find ${expected.join(' and ')}`, has(hits, ...expected), hits.join(', '))
  }

  const expression = await found({ searchText: '\\bf(ez|izeram)\\b', mode: 'regex' })
  t.check('an expression finds both', has(expression, 'fez', 'fizeram'), expression.join(', '))
  const bad = await found({ searchText: '(fez', mode: 'regex' })
  t.check('an invalid expression finds nothing and breaks nothing', bad.length === 0)
  const again = await found({ searchText: 'prova' })
  t.check('the next search works', has(again, 'prova'))
}
