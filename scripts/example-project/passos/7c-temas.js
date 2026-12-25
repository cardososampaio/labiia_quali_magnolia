// Traz ao projeto, como propostas, os temas da análise temática das memórias,
// pelo mesmo botão da tela de resultados. Ficam pendentes: aceitar ou recusar
// um tema é decisão de quem estuda o exemplo.
async function spec(t) {
  const proj = (await t.module('stores/project-store')).useProjectStore
  const { useAiStore } = await t.module('stores/ai-store')
  const { aiFor } = await t.module('labiia/ai/ai-project-state')
  const { bringThemes } = await t.module('labiia/ai/deliver')
  const { watchAiRuns } = await t.module('labiia/ai/ai-runs-store')
  await assumir(t)
  watchAiRuns()
  const a = aiFor(proj.getState()).analyses.find((x) => x.kind === 'atr' && x.status === 'done' && /M.Boi Mirim/.test(x.question))
  if (!a) { t.check('a análise temática das memórias está pronta', false); return }
  if (a.proposalsDelivered) { t.check('os temas já estão no projeto', true); return }
  const antes = useAiStore.getState().proposals.length
  t.check('temas trazidos', await bringThemes(a.id))
  const novas = useAiStore.getState().proposals.slice(antes)
  const conta = novas.reduce((o, p) => ({ ...o, [p.kind]: (o[p.kind] ?? 0) + 1 }), {})
  t.check('há temas e trechos entre as propostas', novas.length > 7 && novas.every((p) => p.status === 'pending'), JSON.stringify(conta))
  t.log('ENTREGA ' + JSON.stringify(aiFor(proj.getState()).analyses.find((x) => x.id === a.id).delivery))
  await salvar(t)
}
