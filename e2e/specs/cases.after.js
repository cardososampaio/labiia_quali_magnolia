// What cases.js did is there as the project opens again: the cases with their
// roles, other names and characteristics, each speech in its place, and the
// interview that is wholly Ana's.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const tags = (await t.module('stores/tag-store')).useTagStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  await t.until(() => docs.getState().sources.length > 0, 20000)

  const cases = Object.values(state.getState().data.cases)
  const named = (name) => cases.find((c) => codes.getState().findCode(c.codeGuid)?.name === name)
  t.check('15 cases', cases.length === 15, String(cases.length))
  t.check('one moderator, who keeps the other name', cases.filter((c) => c.role === 'moderator').length === 1 && named('Moderadora')?.aliases.includes('Entrevistadora'))
  const source = (name) => docs.getState().sources.find((s) => s.name.startsWith(name))
  const heard = (name, person) => source(name)?.selections.filter((s) => s.codings.some((c) => c.codeGuid === named(person)?.codeGuid)).length
  t.check('each speech is there', heard('Grupo focal', 'Ana') === 3 && heard('Entrevista com Ana', 'Ana') === 2 && heard('Conversa longa', 'P1') === 250, [heard('Grupo focal', 'Ana'), heard('Entrevista com Ana', 'Ana'), heard('Conversa longa', 'P1')].join())
  t.check("the interview is wholly Ana's", named('Ana')?.wholeSourceGuids.includes(source('Entrevista com Ana')?.guid))
  const category = tags.getState().categories.find((c) => c.name === 'Gender')?.guid
  const F = tags.getState().tags.find((x) => x.categoryGuid === category && (x.value ?? x.name) === 'F')
  t.check('three cases are F', F?.memberCodeGuids?.length === 3, String(F?.memberCodeGuids?.length))
  const tabs = (await t.module('stores/analysis-tabs-store')).useAnalysisTabsStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const matrix = Object.values(tabs.getState().instances).find((i) => i.toolType === 'framework-matrix')
  t.check('the matrix by case is there, with its text', Object.entries(matrix?.config?.summaries ?? {}).some(([k, v]) => k.startsWith(`case:${named('Ana').codeGuid}|`) && v === 'Ana espera menos'))
  t.check('and the version that wrote it can edit it', !project.getState().newerFormat)
  const rows = await t.until(() => { const r = document.querySelectorAll('.labiia-cases [role="option"]'); return r.length > 5 && r }, 8000)
  t.check('the panel lists them', !!rows)
}
