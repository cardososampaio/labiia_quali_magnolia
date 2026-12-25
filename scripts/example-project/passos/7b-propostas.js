// Sugestões de um aplicativo de IA conectado, pelas mesmas ferramentas que ele
// usa. A maior parte fica pendente, para a pessoa treinar aceitar e recusar.
async function spec(t) {
  const doc = (await t.module('stores/document-store')).useDocumentStore
  const cod = (await t.module('stores/code-store')).useCodeStore
  const { useAiStore } = await t.module('stores/ai-store')
  const { answerAppCall } = await t.module('utils/ai/apps')
  const { approve, deny } = await t.module('utils/ai/apply')
  const { labiiaData } = await t.module('labiia/state/store')
  const { useTagStore } = await t.module('stores/tag-store')
  const D = await lerJson('montagem/dados.json')
  const P = await lerJson('montagem/propostas.json')
  const guidDe = fontesPorId(doc), k = codigosPorId(D, cod)
  const APP = 'Claude, na montagem do exemplo'
  if (useAiStore.getState().sessions.some((x) => x.app === APP)) { t.check('as sugestões já estão no projeto', true); return }
  useAiStore.getState().allowApps(true)
  const pede = (name, input) => {
    const antes = useAiStore.getState().proposals.length
    answerAppCall({ callId: 'exemplo', session: 'exemplo', client: APP, name, input })
    return useAiStore.getState().proposals.slice(antes)
  }
  for (const l of ['list_documents', 'list_codes', 'list_attributes', 'list_records']) pede(l, {})
  const ref = (grupo, guid) => Object.entries(useAiStore.getState().refs[grupo] ?? {}).find(([, v]) => (v?.guid ?? v) === guid)?.[0]
  const troca = (v) => Array.isArray(v) ? v.map(troca) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, troca(b)])) : typeof v !== 'string' ? v
    : v.startsWith('doc:') ? ref('documents', guidDe[v.slice(4)])
    : v.startsWith('cod:') ? ref('codes', k[v.slice(4)] ?? cod.getState().codes.find((c) => c.name === v.slice(4))?.guid)
    : v.startsWith('atr:') ? ref('attributes', useTagStore.getState().categories.find((c) => c.name === v.slice(4))?.guid)
    : v.startsWith('tipo:') ? ref('recordTypes', labiiaData().recordTypes.find((r) => r.name === v.slice(5))?.guid)
    : v.startsWith('campo:') ? ref('fields', labiiaData().recordTypes.flatMap((r) => r.fields).find((f) => f.name === v.slice(6))?.guid) : v
  t.log('REFS ' + JSON.stringify(Object.fromEntries(Object.entries(useAiStore.getState().refs).map(([a, b]) => [a, typeof b === 'object' ? Object.entries(b).slice(0, 2) : b]))).slice(0, 900))
  const falhas = [], codigosNovos = []
  for (const x of P) {
    // N1 e N2 são os códigos propostos aqui; as análises de IA já propuseram outros.
    const n = /^N(\d)$/.exec(x.input.code ?? '')
    const novas = pede(x.name, troca(n ? { ...x.input, code: codigosNovos[n[1] - 1] } : x.input))
    if (!novas.length) { falhas.push(`${x.name} ${JSON.stringify(troca(x.input)).slice(0, 260)}`); continue }
    if (novas[0].change.type === 'newCode') codigosNovos.push(novas[0].change.ref)
    if (x.decisao === 'aceita') approve(novas.map((p) => p.id))
    if (x.decisao === 'recusada') deny(novas.map((p) => p.id))
  }
  t.check('toda sugestão entrou', falhas.length === 0, falhas.join(' || '))
  const conta = {}
  for (const p of useAiStore.getState().proposals.filter((p) => p.model === APP)) conta[p.status] = (conta[p.status] ?? 0) + 1
  t.check('sugestões por situação', !conta.failed, JSON.stringify(conta))
  // Quem abre o exemplo decide se deixa um aplicativo de IA ler o projeto.
  useAiStore.getState().allowApps(false)
  await salvar(t)
}
