// Runs after similar-terms.js on the same project: the saved query comes back
// with its terms and finds the same.

async function spec(t) {
  const queries = (await t.module('stores/query-store')).useQueryStore
  const was = JSON.parse(localStorage.getItem('e2e-similar') ?? 'null')
  t.check('the first run left what it saved', !!was?.forms)
  const saved = await t.until(() => queries.getState().savedQueries.find((q) => q.name === 'Cansaço e parecidos'), 10000)
  t.check('the saved query is in the reopened project', !!saved)
  if (!saved || !was) return
  t.check('with the same forms', JSON.stringify(saved.query.codeCondition.forms) === JSON.stringify(was.forms), JSON.stringify(saved.query.codeCondition))
  queries.getState().setComplexQuery(saved.query)
  await t.until(() => queries.getState().isActive && !queries.getState().isLoading, 20000)
  t.check('and finds the same', queries.getState().results.length === was.count && was.count > 0, `${queries.getState().results.length} / ${was.count}`)
  localStorage.removeItem('e2e-similar')
}
