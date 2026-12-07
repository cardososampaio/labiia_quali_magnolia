/**
 * The functions an independent evaluator of the thematic analysis can have,
 * and how many of each a run may open.
 *
 * The skill says to evaluate a phase, correct once and go on, and never to
 * repeat a phase indefinitely. Written only in the instructions, that rule
 * depends on the model remembering it; here the program counts the
 * evaluators by function and phase and refuses the one past the limit, with
 * a reply that says what to do instead.
 *
 * A directed review (`revisao_dirigida`) is the one exception for gates,
 * contestation and adequacy: after a correction, only another evaluation in a
 * clean context can change a substantive FAIL, so one more is allowed, for
 * the criteria, themes or pairs that failed.
 */

export const FUNCOES = ['rival', 'contestador', 'guardiao', 'adequacao', 'portao', 'caso', 'outra'] as const
export type Funcao = (typeof FUNCOES)[number]
export const FASES = ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6'] as const
export type Fase = (typeof FASES)[number]

interface Limit {
  /** Evaluators that ended without an error, per scope. */
  max: number
  /** Directed reviews allowed after the first one, per scope. */
  directed: number
  /** What the limit is counted over. */
  scope: 'phase' | 'analysis' | 'case'
}

const LIMITS: Record<Funcao, Limit> = {
  // The rival does its own analysis up to candidate themes, once: a second
  // rival reads the whole corpus again. One per case in a multiple-case corpus.
  rival: { max: 1, directed: 0, scope: 'analysis' },
  portao: { max: 1, directed: 1, scope: 'phase' },
  contestador: { max: 1, directed: 1, scope: 'phase' },
  guardiao: { max: 1, directed: 0, scope: 'phase' },
  adequacao: { max: 1, directed: 1, scope: 'phase' },
  caso: { max: 1, directed: 0, scope: 'case' },
  outra: { max: 2, directed: 0, scope: 'phase' }
}

/** What a run has opened for one function and scope. */
export interface Opened {
  /** Evaluators opened without a directed review. */
  normal: number
  /** Of those, the ones that ended with an error and produced nothing. */
  failed: number
  /** Directed reviews opened. */
  directed: number
}

export interface Declared {
  funcao: Funcao
  fase: Fase
  revisao_dirigida?: boolean
  caso?: string
}

/** The key a function is counted under. */
export function openedKey(d: Declared): string {
  const limit = LIMITS[d.funcao]
  const caso = d.caso?.trim().toLowerCase()
  if (limit.scope === 'analysis') return caso ? `${d.funcao}|caso:${caso}` : d.funcao
  if (limit.scope === 'case') return `${d.funcao}|caso:${caso ?? ''}`
  return `${d.funcao}|${d.fase}`
}

const NAMES: Record<Funcao, string> = {
  rival: 'analista rival',
  portao: 'avaliador de portão',
  contestador: 'contestador',
  guardiao: 'guardião experiencial',
  adequacao: 'avaliador de adequação',
  caso: 'análise de caso',
  outra: 'subagente de outra função'
}

/** Why this evaluator may not be opened, as the reply the model gets; null
 *  when it may. */
export function refusal(d: Declared, opened: Opened | undefined): string | null {
  const limit = LIMITS[d.funcao]
  const o = opened ?? { normal: 0, failed: 0, directed: 0 }
  const name = NAMES[d.funcao]
  if (limit.scope === 'case' && !d.caso?.trim()) return 'argumento inválido: caso (diga o nome do caso que este subagente analisa)'
  if (d.revisao_dirigida) {
    if (limit.directed === 0) return `revisao_dirigida não se aplica a ${name}`
    if (o.normal - o.failed < 1) return `revisao_dirigida só cabe depois de um primeiro ${name} da mesma fase; abra-o sem revisao_dirigida`
    if (o.directed >= limit.directed) {
      return `já houve reavaliação dirigida de ${name} para ${d.fase}. Registre o resultado como está, inclusive um FAIL, e siga para a fase seguinte.`
    }
    return null
  }
  if (o.normal - o.failed < limit.max) return null
  switch (d.funcao) {
    case 'portao':
      return (
        `já houve avaliador de portão para ${d.fase}. Registre em saida/portao-${d.fase}.md o que corrigiu e siga para a fase seguinte. ` +
        'Uma reavaliação só cabe com revisao_dirigida: true, quando houve critério insuficiente, e só para esses critérios.'
      )
    case 'rival':
      return 'já houve analista rival nesta análise. Use o que ele gravou; um novo rival só cabe se o anterior terminou com erro.'
    case 'contestador':
    case 'adequacao':
      return `já houve ${name} para ${d.fase}. Uma segunda leitura só cabe com revisao_dirigida: true, e só dos temas ou pares afetados.`
    default:
      return `já houve ${name} para ${d.fase}${limit.max > 1 ? ` (${limit.max} no máximo)` : ''}. Registre o que tem e siga.`
  }
}

/**
 * Text the program joins to the instructions of each evaluator, so what the
 * skill asks of the function does not depend on the main analyst repeating
 * it. The rival reads the whole corpus and saves each part before the next,
 * so an interruption loses nothing and no single reply carries the whole
 * analysis; the gate evaluator names the weakest theme and the worst problem
 * even when everything looks adequate, as the skill requires.
 */
const FIXED_TEXT: Partial<Record<Funcao, string>> = {
  rival:
    'Faça a sua própria análise do corpus até os temas candidatos, com a lente indicada. Leia o corpus inteiro, parte por parte. ' +
    'Depois de cada parte lida, acrescente os excertos e códigos dessa parte ao seu registro de evidências (o arquivo .jsonl da entrega) ' +
    'com acrescentar_arquivo, antes de ler a próxima. Confira os excertos com verificar_citacoes. Ao fim, grave os seus temas candidatos. ' +
    'O objetivo é a melhor leitura possível do corpus, não discordar de alguém.',
  portao:
    'Leia skill/referencias/rubrica-e-ancoras.md e os arquivos recebidos. Grave a avaliação no arquivo da entrega. ' +
    'A primeira linha é "resultado: PASS" ou "resultado: FAIL". Para cada critério, dê forte, adequado, frágil ou insuficiente, ' +
    'com o trecho que justifica. Aponte sempre o tema mais fraco e o problema mais grave.'
}

/** Where the rival of the guided flow keeps its files and checks its
 *  quotations: its map stays in `rival/`, and its literal excerpts are
 *  checked against the corpus like the main analyst's. */
export const RIVAL_FOLDER = 'rival/'
export const RIVAL_QUOTES = 'rival/citacoes.jsonl'
export const RIVAL_QUOTE_CHECK = 'rival/verificacao-citacoes.jsonl'

/** The guided flow's text for the rival: the same reading, with its files
 *  in `rival/` and its quotations checked against the corpus folder. */
const RIVAL_GUIDED =
  'Faça a sua própria análise do corpus até os temas candidatos, com a lente indicada. Leia o corpus inteiro, bloco a bloco, com ler_bloco ' +
  '(os blocos estão em programa/blocos.jsonl). Depois de cada bloco lido, feche-o com fechar_bloco (fase F2, codificado ou ' +
  'sem_material com a razão) e mande em registros os excertos e códigos desse bloco, no formato do registro de evidências da skill: ' +
  `o programa os acrescenta a rival/evidencias.jsonl, extrai as citações literais para ${RIVAL_QUOTES} e as confere ` +
  `(output ${RIVAL_QUOTE_CHECK}), e devolve a conferência. Na mesma resposta, feche um bloco e leia o seguinte. Você grava só em rival/. ` +
  'Uma citação achada em outra linha do mesmo documento o programa corrige sozinho; corrija só as outras que a conferência apontar. ' +
  'Ao fim, grave os seus temas candidatos. O objetivo é a melhor leitura possível do corpus, não discordar de alguém.'

/** The guided flow's addition for a gate: the coverage map the program
 *  computes, and the blocks record, show where the phase looked. */
const GATE_GUIDED =
  'Se receber programa/cobertura.md, use esse mapa para julgar se todo o material relevante para a pergunta foi considerado: ' +
  'ele mostra, por bloco do corpus, a decisão do analista e quantos excertos verificados caem ali. É informação, não nota.'

const EVERY_FUNCTION =
  'Leia de skill/ só o que estas instruções indicarem. Chame na mesma resposta as ferramentas que não dependem uma da outra.'

/** What the program adds to an evaluator's instructions: the fixed text of
 *  its function, the files it must write before it ends, and the rule for
 *  every function. */
export function fixedText(funcao: Funcao | undefined, entrega: readonly string[], flow?: 2): string {
  const parts: string[] = []
  const own = funcao === 'rival' && flow === 2 ? RIVAL_GUIDED : funcao ? FIXED_TEXT[funcao] : undefined
  if (own) parts.push(own)
  if (funcao === 'portao' && flow === 2) parts.push(GATE_GUIDED)
  if (entrega.length) parts.push(`Antes de terminar, grave:\n${entrega.map((p) => `- ${p}`).join('\n')}`)
  parts.push(EVERY_FUNCTION)
  return parts.join('\n\n')
}
