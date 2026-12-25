/**
 * The interpretive gate of each phase, and what follows from it.
 *
 * - It opens only after the phase's files are written, and gets those files
 *   and the rubric, never the reasoning of who produced them.
 * - The evaluator grades each criterion with the passage that decides; the
 *   program works out the result: any `insuficiente`, or a theme that is only
 *   a topic summary, is FAIL.
 * - `frágil` or worse leads to one correction. Only `insuficiente` leads to
 *   one new evaluation, of those criteria alone, and its result stands. A
 *   FAIL that remains goes to the final status: it never becomes approval.
 * - An evaluation that could not be read after the new tries counts as FAIL
 *   for not having been done.
 */
import { tv, tx, valorDe } from '../idioma'
import { normalized } from '../near-match'
import { cel, escrever, partes, REF, sistema, tabela, type Cx, type Parecer } from './contexto'
import { arr, Leitor, obj, s, um, type Problemas } from './leitor'
import { aplicar, esquemaCorrecao, lerCorrecao, type Alcance, type Aplicada, type Correcao, type TemaProposto } from './mudancas'
import { semResposta } from './pedido'
import type { Tema } from './registro'

const NOTAS = ['forte', 'adequado', 'frágil', 'insuficiente'] as const
const CLASSES = ['padrão de significado', 'misto', 'resumo de tópico'] as const
const DE_TEMA = ['padrão de significado', 'conceito organizador', 'coerência com variação', 'distinção', 'lastro e adequação', 'especificidade do corpus']

export const CRITERIOS: Record<string, string[]> = {
  F0: ['decisões justificadas', 'estatuto das fontes', 'contaminação', 'limites do que se pode afirmar'],
  F1: ['envolvimento com o corpus', 'abertura', 'atenção ao dispositivo'],
  F2: ['especificidade', 'distância do instrumento', 'alcance interpretativo', 'lastro'],
  F3: DE_TEMA,
  F4: ['ameaça real', 'autoria das condições', 'contraevidência', 'consequência', 'honestidade do estatuto'],
  F5: DE_TEMA,
  F6: ['argumento', 'uso analítico do excerto', 'resposta à pergunta', 'proporção das afirmações', 'literatura']
}
const SECAO_RUBRICA: Record<string, string> = { F1: 'F1', F2: 'F2', F3: 'F3 e F5', F4: 'F4', F5: 'F3 e F5', F6: 'F6' }
const SECAO_SKILL: Record<string, string> = { F0: 'F0', F1: 'F1', F2: 'F2', F3: 'F3', F4: 'F4', F5: 'F5', F6: 'F6' }

interface Nota {
  criterio: string
  alvo: string
  nota: (typeof NOTAS)[number]
  trecho: string
  /** The passage is not in the material as the evaluator copied it. */
  solto?: true
  razao: string
}
/** Above this share of passages not found, the evaluation is asked again.
 *  Below it they are marked in the file: a slip in copying one passage does
 *  not justify redoing thirty grades. */
const SOLTOS_MAX = 0.25
interface ParecerBruto {
  notas: Nota[]
  temas: { tema: string; classificacao: (typeof CLASSES)[number]; frase: string }[]
  temaFraco: string
  problemaGrave: string
  afirmacaoExposta: string
  mudariaNota: string
}

/** An answer that says there is no weak point: the rubric takes it as an
 *  evaluation not done. */
const SEM_PROBLEMA = /^(não há|nenhum|nenhuma|nada|sem problemas?|no hay|ningún|ninguno|ninguna|sin problemas?|none|nothing|there (?:is|are) no(?:ne)?|no (?:problems?|issues?|weak(?:ness|nesses| points?))|n\/a)(?=[\s.,;:!]|$)/i

function avisar(cx: Cx, aviso: string): void {
  if (!cx.avisos.includes(aviso)) cx.avisos.push(aviso)
}

/** The material that fits in one request. The first item is what is
 *  evaluated: it stays, in its short form when the whole one does not fit,
 *  and cut at a line as the last resort. The others are left out from the end
 *  of the list. The dossier says what the step did not read. */
function caber(cx: Cx, quem: 'principal' | 'avaliador', e: Entrada, reserva: number): [string, string][] {
  const livre = cx.passos.cabem(quem) - reserva
  const tamanho = (xs: [string, string][]): number => xs.reduce((soma, [t, x]) => soma + t.length + x.length, 0)
  const out = [...e.material]
  const [titulo, inteiro] = out[0]!
  if (e.curto && tamanho([[titulo, inteiro]]) > livre) {
    out[0] = [titulo, e.curto()]
    avisar(cx, tx`Portão ${e.fase}: “${titulo}” não coube inteiro no pedido e o passo trabalhou com a versão curta, sem os memos de cada bloco ou sem o texto dos excertos.`)
  }
  while (out.length > 1 && tamanho(out) > livre) {
    const [fora] = out.pop()!
    avisar(cx, tx`Portão ${e.fase}: “${fora}” não coube no pedido e o passo trabalhou sem esse texto.`)
  }
  if (tamanho(out) > livre) {
    const max = Math.max(0, livre - titulo.length)
    const texto = out[0]![1].slice(0, max)
    out[0] = [titulo, texto.slice(0, texto.lastIndexOf('\n') + 1 || max)]
    avisar(cx, tx`Portão ${e.fase}: “${titulo}” não coube no pedido e o passo leu só o começo dele.`)
  }
  return out
}

/** The texts a correction may change, when all of them do not fit in half of
 *  a request: those the evaluation names come first, then the shortest. */
export function textosParaCorrigir(textos: Record<string, string>, parecer: string, max: number): Record<string, string> {
  const nomes = Object.keys(textos)
  if (nomes.reduce((soma, k) => soma + textos[k]!.length, 0) <= max) return textos
  const citado = (k: string): boolean => new RegExp(`(?<![\\p{L}\\d])${k.replace(/^memo_(?=B\d)/, '').replace(/[^\p{L}\d_]/gu, '.')}(?![\\p{L}\\d])`, 'u').test(parecer)
  let livre = max
  const ficam = new Set<string>()
  for (const k of [...nomes].sort((a, b) => Number(citado(b)) - Number(citado(a)) || textos[a]!.length - textos[b]!.length)) {
    if (textos[k]!.length > livre) continue
    livre -= textos[k]!.length
    ficam.add(k)
  }
  return Object.fromEntries(nomes.filter((k) => ficam.has(k)).map((k) => [k, textos[k]!]))
}

export interface Entrada {
  fase: string
  /** What the evaluator reads, by title. */
  material: [string, string][]
  /** The first item without its longest part, for when it does not fit. */
  curto?: () => string
  temas: Tema[]
}

async function avaliar(cx: Cx, entrada: Entrada, so: { criterio: string; alvo: string }[] | null, chave: string): Promise<ParecerBruto> {
  const e = { ...entrada, material: caber(cx, 'avaliador', entrada, 40_000) }
  const porTema = e.temas.length > 0 && (e.fase === 'F3' || e.fase === 'F5')
  const pares = so ?? (porTema ? e.temas.flatMap((t) => CRITERIOS[e.fase]!.map((criterio) => ({ criterio, alvo: t.id }))) : CRITERIOS[e.fase]!.map((criterio) => ({ criterio, alvo: '' })))
  const lido = normalized(e.material.map(([, t]) => t).join('\n')).text.toLowerCase()
  const temasPedidos = porTema ? (so ? e.temas.filter((t) => so.some((x) => x.alvo === t.id)) : e.temas) : []
  return cx.passos.pedir<ParecerBruto>({
    chave,
    dispensavel: true,
    quem: 'avaliador',
    funcao: 'portao',
    fase: e.fase,
    sistema: await sistema(cx, 'avaliador', [
      ['SKILL.md', SECAO_SKILL[e.fase]!],
      [`${REF}rubrica-e-ancoras.md`, '1. Como usar'],
      [`${REF}rubrica-e-ancoras.md`, '2. Escala'],
      ...(SECAO_RUBRICA[e.fase] ? [[`${REF}rubrica-e-ancoras.md`, SECAO_RUBRICA[e.fase]!] as [string, string]] : []),
      [`${REF}rubrica-e-ancoras.md`, '4. Ranking forçado'],
      [`${REF}rubrica-e-ancoras.md`, '5. Âncoras contrastivas'],
      ...(e.fase === 'F6' ? [[`${REF}evidencias-e-relato.md`, '8. Checklist de relato'] as [string, string]] : [])
    ]),
    texto: partes(
      [
        tx('O que fazer'),
        tx`Aplique o portão interpretativo de ${e.fase} ao material abaixo. Sua função é encontrar o que falha: uma avaliação sem nenhum problema apontado será lida como não feita. ` +
          tx('Avalie a análise, não a documentação nem o formato; os resultados que o programa calculou já são conferidos à parte.\n\n') +
          tx`Dê uma nota a cada par:\n${pares.map((x) => `- ${tv(x.criterio)}${x.alvo ? ` (${x.alvo})` : ''}`).join('\n')}\n\n` +
          tx('O trecho que justifica a nota é copiado do material, curto (até 30 palavras).') +
          (so ? tx('\n\nEsta é uma reavaliação depois da correção, só dos critérios que estavam insuficientes. Julgue o que está escrito agora.') : '')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      ...e.material
    ),
    campos: obj({
      criterios: arr(
        obj({
          criterio: s(tx('Exatamente como na lista.')),
          alvo: s(tx('Só o ID do tema, ou vazio.')),
          nota: um(NOTAS),
          trecho: s(tx('Trecho copiado do material avaliado.')),
          razao: s(tx('Por que esta nota, comparando com as âncoras.'))
        })
      ),
      ...(temasPedidos.length ? { temas: arr(obj({ tema: um(temasPedidos.map((t) => t.id), tx('Só o ID do tema.')), classificacao: um(CLASSES), frase: s(tx('A frase do material que decide.')) })) } : {}),
      tema_mais_fraco: s(e.temas.length ? tx('O tema mais fraco e o que o tornaria defensável ou o faria cair.') : tx('O ponto mais fraco do que foi produzido nesta fase.')),
      problema_mais_grave: s(tx('O problema mais grave da fase, mesmo que pequeno.')),
      afirmacao_mais_exposta: s(tx('A afirmação com menos evidência em relação ao que diz.')),
      mudaria_nota: s(tx('O que mudaria uma nota para cima ou para baixo.'))
    }),
    porItem: { criterios: ['criterio', 'alvo'], temas: ['tema'] },
    ler: (v, p: Problemas) => {
      const l = Leitor.de(v, p)
      const notas = l.lista('criterios', 1).map((c): Nota => {
        const trecho = c.texto('trecho')
        const t = normalized(trecho.replace(/^["“]|["”]$/g, '')).text.trim().toLowerCase()
        const solto = !!t && !t.split(/\s*(?:\[\.\.\.\]|…|\.\.\.)\s*/).every((parte) => lido.includes(parte.replace(/\.$/, '')))
        // The pair is sometimes written whole in the first field, as the list shows it.
        const escrito = /^(.*?)(?:\s*\((T[A-Z]*\d+)\))?$/.exec(c.texto('criterio').toLowerCase().replace(/\((t[a-z]*\d+)\)$/, (x) => x.toUpperCase()))!
        return { criterio: valorDe(escrito[1]!, CRITERIOS[e.fase]!) ?? escrito[1]!, alvo: c.idOpcional('alvo') || (escrito[2] ?? ''), nota: c.umDe('nota', NOTAS), trecho, ...(solto ? { solto: true as const } : {}), razao: c.texto('razao', 10) }
      })
      const soltos = notas.filter((y) => y.solto)
      if (soltos.length > notas.length * SOLTOS_MAX) l.leve(tx`estes trechos não estão no material avaliado; copie-os como estão: ${soltos.map((y) => `“${y.trecho}”`).join('; ')}`)
      for (const x of pares) {
        if (!notas.some((y) => y.criterio === x.criterio && (!x.alvo || y.alvo === x.alvo))) l.grave(tx`falta a nota de ${tv(x.criterio)}${x.alvo ? ` (${x.alvo})` : ''}`)
      }
      const temas = temasPedidos.length
        ? l.lista('temas', 1).map((t) => ({ tema: t.tema('tema', temasPedidos), classificacao: t.umDe('classificacao', CLASSES), frase: t.texto('frase') }))
        : []
      for (const t of temasPedidos) if (!temas.some((x) => x.tema === t.id)) l.grave(tx`falta a classificação de ${t.id}`)
      const ponto = (k: string): string => {
        const t = l.texto(k, 15)
        if (SEM_PROBLEMA.test(t)) l.grave(tx`${k}: o ranking é obrigatório mesmo quando tudo parece adequado`)
        return t
      }
      return {
        notas: notas.filter((y) => pares.some((x) => x.criterio === y.criterio && (!x.alvo || x.alvo === y.alvo))),
        temas: temas.filter((t) => temasPedidos.some((x) => x.id === t.tema)),
        temaFraco: ponto('tema_mais_fraco'),
        problemaGrave: ponto('problema_mais_grave'),
        afirmacaoExposta: l.texto('afirmacao_mais_exposta', 10),
        mudariaNota: l.texto('mudaria_nota', 10)
      }
    },
    atividade: { kind: 'guided', step: 'gate', phase: e.fase }
  })
}

/** A list of criteria, as the reader sees them. */
export const notasTexto = (ks: readonly string[]): string => ks.map((k) => k.replace(/^(.*?)(?= \(T|$)/, (c) => tv(c))).join('; ')
const chaveNota = (x: { criterio: string; alvo: string }): string => (x.alvo ? `${x.criterio} (${x.alvo})` : x.criterio)

function resumir(fase: string, arquivo: string, b: ParecerBruto): Parecer {
  const insuficientes = b.notas.filter((x) => x.nota === 'insuficiente').map(chaveNota)
  for (const t of b.temas) {
    const k = chaveNota({ criterio: DE_TEMA[0]!, alvo: t.tema })
    if (t.classificacao === 'resumo de tópico' && !insuficientes.includes(k)) insuficientes.push(k)
  }
  return {
    fase,
    resultado: insuficientes.length ? 'FAIL' : 'PASS',
    arquivo,
    insuficientes,
    frageis: b.notas.filter((x) => x.nota === 'frágil').map(chaveNota),
    temaFraco: b.temaFraco,
    problemaGrave: b.problemaGrave,
    afirmacaoExposta: b.afirmacaoExposta
  }
}

function parecerTexto(p: Parecer, b: ParecerBruto, titulo: string): string {
  return [
    tx`resultado: ${p.resultado}`,
    '',
    `# ${titulo}`,
    '',
    tx('Avaliação feita em contexto limpo; o resultado foi calculado pelo programa a partir das notas.'),
    '',
    tabela([tx('Critério'), tx('Tema'), tx('Nota'), tx('Trecho'), tx('Razão')], b.notas.map((x) => [x.criterio, x.alvo, x.nota, x.solto ? tx`${x.trecho} (não localizado no material com estas palavras)` : x.trecho, x.razao])),
    '',
    ...(b.temas.length ? [tabela([tx('Tema'), tx('Classificação'), tx('Frase que decide')], b.temas.map((t) => [t.tema, t.classificacao, t.frase])), ''] : []),
    tx`- Ponto mais fraco: ${b.temaFraco}`,
    tx`- Problema mais grave da fase: ${b.problemaGrave}`,
    tx`- Afirmação mais exposta: ${b.afirmacaoExposta}`,
    tx`- O que mudaria uma nota: ${b.mudariaNota}`,
    ''
  ].join('\n')
}

export interface Fase {
  fase: string
  /** The material as it is now; asked again after the correction. */
  entrada: () => Entrada
  alcance: () => Alcance
  novoTema: (t: TemaProposto) => Tema
  /** The requests that come after the gate when it changes nothing. They run
   *  while it evaluates, on a copy (`Passos.adiantado`). */
  adiantar?: (cx: Cx) => Promise<unknown>
  /** Files, audits and coherence again after the changes. */
  regravar: (retirados: string[]) => Promise<void>
  /** What the correction also has to answer (the audits' findings, in F6). */
  extra?: () => string
}

/** Opens the phase's gate, corrects once and evaluates again only what was
 *  insufficient. */
export async function portao(cx: Cx, f: Fase): Promise<Parecer> {
  const arquivo = `saida/portao-${f.fase}.md`
  let bruto: ParecerBruto
  const passos = f.adiantar && !cx.passos.feitos[`portao.${f.fase}`] ? cx.passos.adiantado() : null
  // A failure here shows up when the step's turn comes.
  if (passos) f.adiantar!({ ...cx, passos, reg: cx.reg.copia(), avisos: [...cx.avisos], trilha: [...cx.trilha] }).catch(() => undefined)
  try {
    bruto = await avaliar(cx, f.entrada(), null, `portao.${f.fase}`)
  } catch (err) {
    if (!semResposta(err)) throw err
    // Not evaluated is not approved; the analysis goes on and says so.
    const p: Parecer = { fase: f.fase, resultado: 'FAIL', arquivo, naoFeito: true, insuficientes: [tx('avaliação não feita')], frageis: [], temaFraco: '', problemaGrave: tx('avaliação não feita'), afirmacaoExposta: '' }
    cx.pareceres.push(p)
    await escrever(cx, arquivo, tx`resultado: FAIL\n\n# Portão ${f.fase}\n\nO avaliador não entregou um parecer utilizável depois de duas novas tentativas. A avaliação conta como não feita.\n`)
    return p
  }
  const p = resumir(f.fase, arquivo, bruto)
  cx.pareceres.push(p)
  const texto = parecerTexto(p, bruto, tx`Portão ${f.fase}`)
  await escrever(cx, arquivo, texto)
  if (!p.insuficientes.length && !p.frageis.length) return p

  cx.passos.descartar()
  const todos = f.alcance()
  const alcance = { ...todos, textos: textosParaCorrigir(todos.textos, texto, cx.passos.cabem('principal') / 2) }
  const deFora = Object.keys(todos.textos).length - Object.keys(alcance.textos).length
  if (deFora) avisar(cx, tx`Portão ${f.fase}: ${deFora} texto(s) não couberam no pedido de correção e ficaram como estavam; os que o parecer cita entraram primeiro.`)
  const livres = Object.values(alcance.textos).reduce((soma, t) => soma + t.length, 0)
  const material = caber(cx, 'principal', f.entrada(), livres + texto.length + 40_000)
  const pedido = cx.passos.pedir({
    chave: `correcao.${f.fase}`,
    dispensavel: true,
    quem: 'principal',
    funcao: 'correcao',
    fase: f.fase,
    sistema: await sistema(cx, 'principal', [
      ['SKILL.md', SECAO_SKILL[f.fase]!],
      [`${REF}rubrica-e-ancoras.md`, '5. Âncoras contrastivas']
    ]),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Um avaliador independente apontou problemas no que você produziu. Corrija uma vez o que for corrigível, voltando às evidências; não troque só palavras para agradar ao avaliador. ' +
          'Para cada problema `insuficiente` ou `frágil`: proponha a mudança, ou recuse com a evidência que sustenta o texto como está. ' +
          'Em cada mudança, escreva o conteúdo novo inteiro do campo.') +
          (alcance.novos ? tx(' Um tema que é resumo de tópico precisa ser reconstruído: mude nome, conceito, afirmação e códigos, ou retire-o e proponha outro.') : '')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Parecer'), texto],
      [tx('Também precisa de resposta'), f.extra?.() ?? ''],
      ...material,
      [tx('Textos que podem mudar'), Object.entries(alcance.textos).map(([k, v]) => `## ${k}\n${v}`).join('\n\n')]
    ),
    campos: esquemaCorrecao(alcance),
    ler: (v, pr) => {
      const l = Leitor.de(v, pr)
      const lida = lerCorrecao(l, cx.reg, alcance)
      if (!lida.mudancas.length && !lida.temasNovos.length && !lida.recusadas.length) l.grave(tx('proponha mudanças ou recuse os problemas com razão'))
      return lida
    },
    atividade: { kind: 'guided', step: 'correct', phase: f.fase }
  })
  let c: Correcao
  try {
    c = await pedido
  } catch (err) {
    if (!semResposta(err)) throw err
    // Without a usable correction, the gate's result stands as it was given.
    cx.avisos.push(tx`Portão ${f.fase}: o modelo não entregou uma correção utilizável; os problemas apontados no parecer continuam sem correção.`)
    return p
  }
  const { feitas, retirados } = aplicar(cx.reg, alcance, c, f.novoTema)
  Object.assign(todos.textos, alcance.textos)
  p.corrigido = `saida/correcoes-${f.fase}.md`
  await escrever(cx, p.corrigido, correcoesTexto(f.fase, feitas, c.recusadas))
  await f.regravar(retirados)

  if (p.insuficientes.length) {
    const depois = f.entrada()
    const alvos = p.insuficientes.map((k) => {
      const m = /^(.*?)(?: \((T[A-Z]*\d+)\))?$/.exec(k)!
      return { criterio: m[1]!, alvo: m[2] ?? '' }
    })
    // A criterion about a theme that was withdrawn no longer applies; the
    // themes proposed in its place are evaluated in its stead.
    const vivos = alvos.filter((x) => !x.alvo || depois.temas.some((t) => t.id === x.alvo))
    const antes = new Set(alcance.temas.map((t) => t.id))
    const novos = depois.temas.filter((t) => !antes.has(t.id)).flatMap((t) => CRITERIOS[f.fase]!.map((criterio) => ({ criterio, alvo: t.id })))
    const pares = [...vivos, ...novos]
    if (!pares.length) {
      p.resultado = 'PASS'
      p.insuficientes = []
      p.reavaliado = true
    } else {
      try {
        const b2 = await avaliar(cx, depois, pares, `portao.${f.fase}.reavaliacao`)
        const r = resumir(f.fase, `saida/portao-${f.fase}-reavaliacao.md`, b2)
        await escrever(cx, r.arquivo, parecerTexto(r, b2, tx`Portão ${f.fase}, reavaliação dirigida`))
        p.resultado = r.resultado
        p.insuficientes = r.insuficientes
        p.arquivo = r.arquivo
        p.reavaliado = true
      } catch (err) {
        // Without the new evaluation, the first result stands.
        if (!semResposta(err)) throw err
      }
    }
  }
  return p
}

function correcoesTexto(fase: string, feitas: Aplicada[], recusadas: { problema: string; razao: string }[]): string {
  return [
    tx`# Correções de ${fase}`,
    '',
    tx('Mudanças aplicadas pelo programa depois do portão. A coluna “antes” traz o que estava escrito.'),
    '',
    tabela([tx('O que mudou'), tx('Antes'), tx('Depois'), tx('Motivo')], feitas.map((x) => [x.onde, x.antes, x.depois, x.motivo])),
    '',
    tx('## Problemas recusados, com a razão'),
    '',
    recusadas.length ? recusadas.map((r) => `- ${cel(r.problema)}: ${cel(r.razao)}`).join('\n') : tx('Nenhum.'),
    ''
  ].join('\n')
}
