// Abre cada gravação no leitor e a toca por alguns segundos, no começo e no
// meio: um vídeo pode abrir e não tocar, ou tocar só até onde foi copiado.
async function spec(t) {
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const gravacoes = doc.getState().sources.filter((s) => ['audio', 'video'].includes(s.sourceType))
  t.check('gravações', gravacoes.length === 9, `${gravacoes.length}`)
  for (const s of gravacoes) {
    doc.getState().viewDocument(s.guid)
    const m = await t.until(() => [...document.querySelectorAll('video, audio')].find((e) => e.readyState >= 1), 15000, 200)
    if (!m) { t.check(`${s.name}: abre`, false); continue }
    m.muted = true
    const andou = async (de) => { m.currentTime = de; await m.play().catch((e) => t.log(`play: ${e}`)); await t.sleep(1800); const a = m.currentTime - de; m.pause(); return a }
    const a = await andou(1), b = await andou(m.duration * 0.6)
    t.check(`${s.name}: toca`, a > 0.8 && b > 0.8 && !m.error, `${m.tagName} ${Math.round(m.duration)} s; andou ${a.toFixed(1)} e ${b.toFixed(1)} s${m.videoWidth ? `; ${m.videoWidth}x${m.videoHeight}` : ''}`)
    doc.getState().closeTab(s.guid)
    await t.sleep(300)
  }
}
