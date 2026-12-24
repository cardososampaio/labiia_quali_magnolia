// What sheet-import.js imported is there as the project opens again: the
// table with its texts, decimal values and choice for the lexical analyses,
// and the documents with their characteristics.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const tags = (await t.module('stores/tag-store')).useTagStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  await t.until(() => docs.getState().sources.length > 0, 20000)

  const tableName = 'respostas da população'
  const survey = docs.getState().sources.find((s) => s.sourceType === 'survey' && s.name === tableName)
  const data = survey?.formatData.survey
  t.check('the table is there with 11 respondents', data?.respondents.length === 11, String(data?.respondents.length))
  const person = (id) => data.respondents.find((r) => r.rawRespondentId === id)
  const question = data.questions.find((q) => q.text === 'resposta')
  t.check('a text kept its accents and marks', person('1')?.answers[question?.id] === 'A fila é longa; mas o atendimento, às vezes, compensa a espera.')
  t.check('a name kept its accents', person('2')?.displayName === 'Conceição Lima')
  t.check('the lexical choice is kept', state.getState().data.tables[survey.guid]?.lexicalUnit === 'row', JSON.stringify(state.getState().data.tables))

  const category = (name) => tags.getState().categories.find((c) => c.name === name)
  const value = (name, member) => tags.getState().tags.filter((x) => x.categoryGuid === category(name)?.guid && member(x)).map((x) => x.value).join('|')
  const respondent = (id) => (x) => (x.memberSurveyRespondents ?? []).some((m) => m.sourceGuid === survey.guid && m.id === person(id).id)
  for (const [name, expected] of [['cidade', 'São Paulo'], ['data', '2025-03-25'], ['nota', '7.5'], ['ativo', 'sim']]) t.check(`respondent 1 still has ${name} = ${expected}`, value(name, respondent('1')) === expected, value(name, respondent('1')))
  t.check('the types stayed', category('data')?.type === 'date' && category('nota')?.type === 'numeric' && category('cidade')?.type === 'list', `${category('data')?.type} ${category('nota')?.type} ${category('cidade')?.type}`)
  t.check('yes or no stays a checkbox', state.getState().data.attributeMeta[category('ativo')?.guid]?.display === 'boolean')

  const folder = docs.getState().folders.find((f) => f.name === tableName)
  const inFolder = docs.getState().sources.filter((s) => docs.getState().sourceFolder[s.guid] === folder?.guid)
  t.check('the 11 documents are there', inFolder.length === 11, String(inFolder.length))
  const zoe = inFolder.find((s) => s.name === 'Zoë Simões')
  t.check('with their text', docs.getState().sourceContents[zoe?.guid] === 'O posto mudou de endereço e ninguém avisou os moradores antigos.')
  t.check('and their characteristics', !!zoe && value('nota', (x) => x.memberSourceGuids.includes(zoe.guid)) === '6.25')
}
