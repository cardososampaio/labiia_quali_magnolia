// Reopening what large-sheet.js saved: the time until the project was there,
// and the longest task meanwhile.

// A project this size takes longer to open than the harness allows by default.
window.__e2eOpenMs = 300000

async function spec(t) {
  let longest = 0
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) longest = Math.max(longest, e.duration)
  }).observe({ type: 'longtask', buffered: true })
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const survey = () => docs.getState().sources.find((s) => s.sourceType === 'survey' && s.name === 'large-sheet')
  await t.until(survey, 120000, 20)
  await t.sleep(500)
  // The harness waits 2 s after the project opens before a spec starts.
  t.log(`TIME reopen: ${Math.round(performance.now()) - 2500} ms after the window started loading, longest task ${Math.round(longest)} ms`)
  t.check('the 25,000 respondents are there', survey()?.formatData.survey.respondents.length === 25000)
}
