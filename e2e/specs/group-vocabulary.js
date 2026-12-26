// The vocabulary characteristic of each group: two groups of documents, one
// with a word only it uses, are compared in the app. The word is at the top
// of its group and of what the other uses less, a group with too little text
// gets a notice, and clicking the word opens that group's passages.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const tags = (await t.module('stores/tag-store')).useTagStore
  const tabs = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const queries = (await t.module('stores/query-store')).useQueryStore
  const table = (await t.module('labiia/tables/query-table-state')).useQueryTableState

  const say = (text, times) => Array.from({ length: times }, () => text).join('\n')
  const add = (name, text) => docs.getState().addSource(name, text)
  const coast = [add('Coast 1', say('The boat left early and the school was empty.', 24)), add('Coast 2', say('My boat takes the family to the school.', 24))]
  const hills = [add('Hills 1', say('The wine from the farm is good and the school is far.', 22)), add('Hills 2', say('The family walks up the road to the school.', 24))]
  const island = [add('Island', 'The boat did not come today.')]
  const category = tags.getState().createCategory('Region', 'list')
  for (const [value, members] of [['Coast', coast], ['Hills; "high"', hills], ['Island', island]]) {
    const tag = tags.getState().createTag(value, category, value)
    for (const g of members) tags.getState().assignTagToDocument(tag, g)
  }
  await t.sleep(600)

  const panel = () => [...document.querySelectorAll('.lex-tab')].find(t.visible)
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const button = (label) => [...panel().querySelectorAll('button')].filter(t.visible).find((b) => b.textContent.trim() === label)

  t.press([...document.querySelectorAll('.ribbon-tab')].find((b) => b.textContent.trim() === 'Lexical analyses'))
  const tool = await t.until(() => [...document.querySelectorAll('.ribbon-btn')].find((b) => /^characteristic vocabulary$/i.test(b.querySelector('.ribbon-label')?.textContent.trim() ?? '')), 3000)
  t.check('the ribbon offers the analysis', !!tool, [...document.querySelectorAll('.ribbon-label')].map((l) => l.textContent).join(', '))
  t.press(tool)
  const choice = await t.until(() => [...(panel()?.querySelectorAll('select') ?? [])].find((s) => [...s.options].some((o) => o.textContent.startsWith('Region'))), 15000)
  t.check('"Compare by" offers the attribute, with how many groups it makes', [...(choice?.options ?? [])].some((o) => o.textContent === 'Region (3 groups)'), [...(choice?.options ?? [])].map((o) => o.textContent).join(', '))
  t.check('it waits for a choice', button('Run')?.disabled === true)
  const language = [...panel().querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'en') && [...s.options].some((o) => o.value === 'pt'))
  set(language, 'en')
  set(choice, category)
  await t.sleep(600)
  t.check('with one, it can run', button('Run')?.disabled === false)
  button('Run').click()

  const rowsOf = () => [...(panel()?.querySelectorAll('table') ?? [])].map((x) => [...x.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent.trim())))
  const words = await t.until(() => rowsOf().find((r) => r[0]?.length === 14), 60000)
  t.check('it gives a table of words', !!words, panel()?.querySelector('.lex-error, .lex-note-warn')?.textContent ?? '')
  const first = (group, use) => words.find((r) => r[0] === group && r[1] === use)
  t.check('the word only one group uses is at its top', first('Coast', 'more')?.[3] === 'boat', JSON.stringify(first('Coast', 'more')))
  t.check('and at the top of what the other uses less, with a minus', first('Hills; "high"', 'less')?.[3] === 'boat' && /^[-−]/.test(first('Hills; "high"', 'less')[4]), JSON.stringify(first('Hills; "high"', 'less')))
  t.check('it says how many texts use it', first('Coast', 'more')?.[11] === '2' && first('Coast', 'more')?.[12] === '2')
  t.check('a word of one text only is said to be so', words.some((r) => r[3] === 'wine' && r[1] === 'more' && r[13] === 'one text only'), JSON.stringify(words.find((r) => r[3] === 'wine')))
  t.check('the group with too little text has a notice and no numbers', !words.some((r) => r[0] === 'Island') && panel().textContent.includes('Too little text to compare: Island.'))
  t.check('the figure is drawn', !!panel().querySelector('.lex-tab svg, svg text, canvas'))

  const word = [...panel().querySelectorAll('.lex-word-link')].find((b) => b.textContent === 'boat')
  t.check('a word can be clicked', !!word)
  word.click()
  const found = await t.until(() => queries.getState().isActive && queries.getState().results.length > 0 && queries.getState().results, 10000)
  t.check('it opens the passages of that group only', found?.length === 48 && found.every((r) => coast.includes(r.sourceGuid)), String(found?.length))
  t.check('as a concordance', table.getState().concordance === true && table.getState().mode === 'table')
  t.check('it is saved', !!(await t.until(() => !project.getState().isDirty, 30000)))
}
