// Três dicionários, um por língua: contam palavras escolhidas por quem
// pesquisa, e parte das ocorrências foi revista, com as interjeições fora.
async function spec(t) {
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const proj = (await t.module('stores/project-store')).useProjectStore
  const { generateGuid } = await t.module('utils/guid')
  const { readDocuments } = await t.module('labiia/dictionary/reading')
  const { runDictionary, signatureOf } = await t.module('labiia/dictionary/run')
  const dados = (await t.module('labiia/ai/start-run')).analysisData()
  const pasta = (n) => doc.getState().folders.find((f) => f.name.startsWith(`${n} `)).guid
  const em = (...n) => filtrar(t, n.map(pasta))
  const cats = (o) => ({ categories: Object.entries(o).map(([name, terms]) => ({ id: generateGuid(), name, terms: terms.join('\n') })) })
  const PT = cats({
    'Água e chuva': ['enchente; enchentes', 'alagamento; alag*', 'inundação; inunda*', 'temporal; temporais', 'enxurrada; enxurradas', 'chuva; chuvas'],
    'Terra que cede': ['barreira; barreiras', 'deslizamento; desliz*', 'encosta; encostas', 'desabamento; desab*'],
    'Medo e perda': ['medo; medos', 'susto; assust*', 'desespero; desesper*', 'perdeu; perdi; perderam; perdemos', 'morte; mortes; morreu; morreram'],
    'Fé': ['Deus', 'igreja; igrejas', 'oração; orações; orar; rezar', 'padre; pastor'],
    'Estado': ['prefeitura; prefeituras', 'governo; governos', 'prefeito; prefeita; prefeitos', 'defesa civil', 'secretaria; secretarias', 'ministério; ministérios'],
    'Sinais e avisos': ['alerta; alertas', 'sirene; sirenes', 'aviso; avisos; avisar', 'nuvem; nuvens', 'trovoada; trovão; trovões']
  })
  const ES = cats({
    'Memoria': ['memoria; memorias', 'historia; historias', 'recuerdo; recordar', 'respeto; respetar'],
    'Fe y duelo': ['campo santo; camposanto', 'tumba; tumbas', 'oración; orar', 'capilla; iglesia', 'fe'],
    'Lugar y cuidado': ['ruina; ruinas', 'conservar; conserv*', 'mantenimiento', 'limpieza; maleza'],
    'Riesgo': ['riesgo; riesgos', 'río; ríos', 'evacuar; evacuación', 'volcán; avalancha', 'seguridad']
  })
  const EN = cats({
    'Rain and drought': ['rain; rains; rainfall; rainy', 'drought; droughts', 'sunshine; dry spell; dry spells', 'flood; floods; flooding'],
    'Crops and food': ['maize; beans; millet; sorghum; cassava', 'harvest*', 'hunger; hungry', 'food', 'seed; seeds'],
    'Information': ['radio; radios', 'forecast; forecasts', 'extension worker; extension workers', 'phone; phones', 'information'],
    'Local signs': ['wind; winds', 'cloud; clouds', 'bird; birds', 'tree; trees']
  })
  const FORA = [
    [/meu\s+deus\s*$/i, /deus/i], [/barreiras?\s+(para o acesso|adiciona|natura)/i, /barreira/i],
    [/(ai|ah)[,\s]+(meu\s+)?deus/i, /deus/i]
  ]
  const LISTA = [
    ['Dicionário: água, terra, medo, fé, Estado e sinais', PT, 'document', await em(1, 2, 3, 4), { participantsOnly: false, ignoreLabels: true }],
    ['Dicionário: o que cada pessoa nomeia', PT, 'case', await em(1, 2, 3), { participantsOnly: true, ignoreLabels: true }],
    ['Dicionário em espanhol: Armero', ES, 'respondent', await em(5), { participantsOnly: false, ignoreLabels: false }],
    ['Dicionário em inglês: Uganda e Malaui', EN, 'document', await em(6), { participantsOnly: true, ignoreLabels: true }]
  ]
  const novas = []
  for (const [name, dictionary, unit, docFilter, como] of LISTA) {
    const options = { ignoreAccents: false, longestOnly: true }
    const leitura = readDocuments(dados, docFilter, { unit, ...como })
    const r = runDictionary(leitura, dictionary, options)
    const decisions = {}
    for (const o of r.occurrences) {
      const pontos = Array.from(leitura.texts[o.text].text)
      const antes = pontos.slice(Math.max(0, o.start - 12), o.end).join(''), depois = pontos.slice(o.start, o.end + 16).join('')
      if (FORA.some(([re, m]) => m.test(o.match) && (re.test(antes) || re.test(depois)))) decisions[o.key] = 'excluded'
    }
    const conta = {}
    for (const o of r.occurrences) if (!decisions[o.key]) { const c = r.categories[o.category]; const k = `${c.name}/${c.terms[o.term].label}`; conta[k] = (conta[k] ?? 0) + 1 }
    t.log(`RESUMO ${name} :: ${r.units.length} unidades, ${r.occurrences.length} ocorrências, ${Object.keys(decisions).length} excluídas :: ${JSON.stringify(conta)}`)
    t.check(name, r.occurrences.length > 20, `${r.occurrences.length}`)
    novas.push({ guid: generateGuid(), toolType: 'dictionary', name, config: { docFilter, unit, ...como, dictionary, options, measure: 'count', decisions, signature: signatureOf(leitura, dictionary, options) }, createdDateTime: new Date().toISOString() })
  }
  const nomes = new Set(novas.map((a) => a.name))
  proj.getState().setSavedAnalyses([...proj.getState().savedAnalyses.filter((a) => !nomes.has(a.name)), ...novas])
  await abrirCada(t, novas.map((a) => a.name), 4000)
  await salvar(t)
}
