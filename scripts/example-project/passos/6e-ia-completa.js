// Leva ao projeto as análises terminadas do passo 5c-ia-completa, feitas em
// cópias à parte porque duram horas. Antes, a pasta de cada análise é copiada
// para <dados>/ia-analises; aqui entra a linha do índice, como o programa a gravou
// (preparo/trazer_ia.py). As sugestões de codificação da análise de conteúdo não
// entram: seriam milhares, e esconderiam as que estão lá para praticar.
async function spec(t) {
  const proj = (await t.module('stores/project-store')).useProjectStore
  const { updateAiAnalyses } = await t.module('labiia/ai/ai-project')
  const { aiFor } = await t.module('labiia/ai/ai-project-state')
  const { refreshAiRuns, watchAiRuns } = await t.module('labiia/ai/ai-runs-store')
  const { projectId, analyses } = await lerJson('montagem/ia-completa.json')
  await assumir(t)
  const ai = aiFor(proj.getState())
  t.check('é o mesmo projeto', ai?.projectId === projectId, `${ai?.projectId}`)
  if (ai?.projectId !== projectId) return
  watchAiRuns()
  updateAiAnalyses((l) => [...l.filter((a) => !analyses.some((n) => n.id === a.id)), ...analyses.map((a) => ({ ...a, proposalsDelivered: true }))])
  proj.getState().markDirty()
  await refreshAiRuns()
  const runs = await window.api.ai.runList(projectId)
  for (const a of analyses) {
    const r = runs.find((x) => x.id === a.id)
    t.check(`${a.kind}: resultado no projeto`, r?.status === 'done', JSON.stringify(r).slice(0, 200))
  }
  await salvar(t)
}
