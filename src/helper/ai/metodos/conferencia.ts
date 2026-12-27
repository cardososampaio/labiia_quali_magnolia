/**
 * The last check of what the analysis claims: the answer to the contestation
 * rewrites claims and writes new ones, and nobody has contested those yet.
 *
 * The independent reader compares each final claim with the corpus and says
 * what every extract against it really does. The program applies the verdict:
 * a claim the corpus denies leaves, and one it holds only in part cannot be
 * called sustained. The wording of the reports goes through the same corpus,
 * sentence by sentence, with exact changes the notebook can show.
 */
import { tv, tx } from '../idioma'
import { partes, sistema, tabela, type Cx } from '../atr-conduzida/contexto'
import { arr, idExcerto, Leitor, n, obj, s, um } from '../atr-conduzida/leitor'
import { comCitacoes, problemasDeCitacao, REFERENCIA } from '../atr-conduzida/relato'
import { excertoTexto } from '../atr-conduzida/textos'
import { afirmacoesTexto, docsInteiros, FORCAS, guiado, maisFraca, MEDIADOR, provas, teto, umaLinha, type Afirmacao, type Forca, type Papel } from './comum'

/** The strength is shown beside the name: a model copies it into the name. */
const semForca = (nome: string): string => {
  const fim = FORCAS.map((f) => ` (${tv(f)})`).find((f) => nome.endsWith(f))
  return fim ? nome.slice(0, -fim.length) : nome
}

const CONFERE = ['confere', 'confere em parte', 'não confere'] as const
const PAPEIS = ['contraria', 'limita', 'não se aplica'] as const

interface Julgada {
  id: string
  confere: (typeof CONFERE)[number]
  problema: string
  nome: string
  texto: string
  contra: Record<string, Papel>
  nexo: string
  rival: string
  limite: string
  /** Extracts given in its favour that do not support it. */
  fora: string[]
  forca: Forca
}
/** A line that matters to the question and that no extract covers. */
interface Faltante {
  arquivo: string
  linha: number
  texto: string
  porque: string
}
export interface Conferencia {
  finais: Afirmacao[]
  julgadas: Julgada[]
  antes: readonly Afirmacao[]
  /** Claims the corpus denies. */
  saem: string[]
  faltantes: Faltante[]
}

/** The corpus around the extracts, so that a line is read with the question
 *  before it and what is said next; the whole corpus when it is short. */
export function emVolta(cx: Cx, qs: readonly string[]): [string, string] {
  const max = Math.floor(cx.passos.cabem('principal') * 0.3)
  const inteiro = docsInteiros(cx, Math.min(24_000, max))
  if (inteiro) return [tx('O corpus inteiro, para conferir quem fala e o que vem antes e depois de cada trecho'), inteiro]
  const lugares = [...new Set(qs)].flatMap((q) => {
    const e = cx.reg.excerto(q)
    const arquivo = cx.reg.fontes.find((f) => f.id === e?.fonte)?.arquivo
    const linhas = (e?.localizador.match(/\d+/g) ?? []).map(Number)
    return arquivo && linhas.length ? [{ arquivo, de: linhas[0]!, ate: linhas.at(-1)! }] : []
  })
  const com = (raio: number): string =>
    cx.docs
      .map((d) => {
        const quais = d.linhas.map((_, i) => i + 1).filter((l) => lugares.some((x) => x.arquivo === d.arquivo && l >= x.de - raio && l <= x.ate + raio))
        return quais.length ? `### ${d.arquivo}\n${quais.map((l, i) => `${i && quais[i - 1] !== l - 1 ? '[…]\n' : ''}${l}: ${d.linhas[l - 1]}`).join('\n')}` : ''
      })
      .filter(Boolean)
      .join('\n\n')
  const largo = com(2)
  return [tx('O que vem antes e depois de cada trecho no corpus'), largo.length <= max ? largo : com(1).slice(0, max)]
}

/** The lines no extract of the analysis touches, found by the program: what the
 *  analysis left out cannot depend on the model noticing it. */
function descobertas(cx: Cx, semPerguntas = false): Omit<Faltante, 'porque'>[] {
  const cobertas = new Set<string>()
  for (const e of cx.reg.excertos) {
    const arquivo = cx.reg.fontes.find((f) => f.id === e.fonte)?.arquivo
    const linhas = (e.localizador.match(/\d+/g) ?? []).map(Number)
    for (let l = linhas[0] ?? 0; l && l <= linhas.at(-1)!; l++) cobertas.add(`${arquivo}:${l}`)
  }
  // In a transcript, only what someone answers counts as left out: not the
  // question, nor the heading before the first turn, nor a note such as [laughs].
  const turno = /^[^:]{1,40}:\s/
  const livres = cx.docs
    .flatMap((d) => {
      const turnos = d.linhas.filter((x) => turno.test(x.trim())).length
      const primeiro = turnos * 2 >= d.linhas.length ? d.linhas.findIndex((x) => turno.test(x.trim())) : 0
      const comum = d.linhas.map((texto, i) => ({ arquivo: d.arquivo, linha: i + 1, texto: texto.trim() }))
      return semPerguntas ? comum.filter((x, i) => i >= primeiro && !(turno.test(x.texto) && MEDIADOR.test(x.texto)) && !/^(?:[^:]{1,40}:)?\s*[[(][^\])]*[\])]\W*$/.test(x.texto)) : comum
    })
    .filter((x) => x.texto.length >= 15 && !cobertas.has(`${x.arquivo}:${x.linha}`))
  let espaco = 24_000
  return livres.filter((x) => (espaco -= x.texto.length + 20) >= 0)
}

const FALTANTES_MAX = 6

export async function conferir(cx: Cx, o: { chave: string; fase: string; fontes: number; afirmacoes: readonly Afirmacao[]; /** The interviewer's questions are not evidence, so they are not missing either. */ semPerguntas?: boolean }): Promise<Conferencia> {
  const { reg } = cx
  const livres = descobertas(cx, o.semPerguntas)
  const ids = o.afirmacoes.map((a) => a.id)
  const { julgadas, faltantes } = await cx.passos.pedir<{ julgadas: Julgada[]; faltantes: Faltante[] }>({
    chave: o.chave,
    quem: 'avaliador',
    funcao: 'contestacao',
    fase: o.fase,
    porItem: { afirmacoes: ['id'] },
    sistema: await sistema(cx, 'avaliador', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Estas são as afirmações finais; algumas foram reescritas ou criadas depois da contestação e ninguém as conferiu. Compare cada uma com o corpus, linha por linha: quem fala, a que pergunta responde, o que diz logo depois, a ordem dos acontecimentos, e se outra passagem a desmente. Não confere: o corpus a desmente ou nada nele a apoia. Confere em parte: vale depois de corrigida ou reduzida; escreva-a corrigida, sem acrescentar ideia nova. Ao reduzir o alcance, mantenha a relação que ela afirma e ponha a redução no limite: não a troque pela descrição de um caso. Nexo, rival e limite vão ao relatório em até três frases cada, sobre o que as pessoas dizem e fazem, sem contar o que você conferiu ou mudou. Confira do mesmo modo o nexo e a rival: a rival explica mesmo estes trechos? Refaça toda conta de prazo, data ou quantidade. Depois diga o que cada excerto listado contra ela faz de verdade: contraria a afirmação, só limita o alcance dela, ou não se aplica porque a apoia ou trata de outra coisa. Aponte também os excertos a favor que não a sustentam. Por fim, entre as linhas que nenhum trecho da análise cobre, aponte as que mudam ou completam a resposta à pergunta, como o desfecho de um caso que as afirmações contam pela metade.')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Afirmações'), afirmacoesTexto(reg, o.afirmacoes)],
      emVolta(cx, o.afirmacoes.flatMap((a) => [...a.favor, ...a.contra])),
      [tx('Linhas que nenhum trecho da análise cobre'), livres.map((x) => `${x.arquivo}, ${x.linha}: ${x.texto}`).join('\n')]
    ),
    campos: obj({
      afirmacoes: arr(
        obj({
          id: um(ids),
          confere: um(CONFERE),
          problema: s(tx('O que o corpus mostra de diferente, com o documento e a linha; vazio se confere.')),
          nome: s(tx('O nome da afirmação, corrigido se preciso.')),
          texto: s(tx('A afirmação, corrigida se preciso; igual à original se confere.')),
          nexo: s(tx('O nexo, corrigido se preciso.')),
          rival: s(tx('A rival mais forte que os trechos não desmentem; a mesma, se ela resiste.')),
          limite: s(tx('O limite, com a redução de alcance se houve.')),
          forca: um(FORCAS, tx('A força que a afirmação, já corrigida, tem diante do corpus. Sustentada: varia, tem apoio em mais de um ponto e explica os contrários. Plausível: a rival ainda explica bem. Conjectura: falta apoio.')),
          a_favor_fora: arr(s(idExcerto()), tx('Excertos a favor que não a sustentam; vazio se todos sustentam.')),
          contra: arr(obj({ excerto: s(idExcerto()), papel: um(PAPEIS), razao: s(tx('Por quê, em uma frase para quem lê o relatório.')) }), tx('Um item por excerto listado contra a afirmação.'))
        }),
        tx('Um item por afirmação.')
      ),
      faltantes: arr(obj({ arquivo: s(), linha: n(), porque: s(tx('O que a linha muda ou completa na resposta à pergunta, em uma frase para quem lê o relatório.')) }), tx`Até ${FALTANTES_MAX}, das mais importantes; vazio se nenhuma.`)
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const lidas = l.itens('afirmacoes', 1, (x): Julgada => {
        const id = x.id('id')
        const a = o.afirmacoes.find((y) => y.id === id)
        if (!a) x.grave(tx`afirmação desconhecida: ${id}`)
        const confere = x.umDe('confere', CONFERE)
        const contra: Julgada['contra'] = {}
        for (const y of x.itens('contra', 0, (z) => ({ q: reg.excertoEm(z.texto('excerto')), papel: z.umDe('papel', PAPEIS), razao: z.texto('razao', 8) }))) if (a?.contra.includes(y.q)) contra[y.q] = { papel: y.papel, razao: y.razao }
        const falta = a?.contra.filter((q) => !contra[q]) ?? []
        if (falta.length) x.leve(tx`excertos contrários sem julgamento: ${falta.join(', ')}`)
        return { id, confere, contra, problema: confere === 'confere' ? '' : x.texto('problema', 15), forca: x.umDe('forca', FORCAS), fora: x.textos('a_favor_fora', 0).map((t) => reg.excertoEm(t)).filter((q) => a?.favor.includes(q)), nome: semForca(x.texto('nome', 4)), texto: x.texto('texto', 30), nexo: x.texto('nexo', 20), rival: x.texto('rival', 15), limite: x.texto('limite', 15) }
      })
      const faltam = ids.filter((id) => !lidas.some((x) => x.id === id))
      if (faltam.length) l.grave(tx`afirmações sem conferência: ${faltam.join(', ')}`)
      const faltantes = l.itens('faltantes', 0, (x) => {
        const [arquivo, linha] = [x.texto('arquivo'), x.numero('linha')]
        return { ...livres.find((y) => y.arquivo === arquivo && y.linha === linha), porque: x.texto('porque', 10) }
      })
      return { julgadas: lidas, faltantes: faltantes.filter((x): x is Faltante => !!x.texto).slice(0, FALTANTES_MAX) }
    },
    atividade: guiado('verify')
  })
  const de = (id: string): Julgada => julgadas.find((x) => x.id === id)!
  const negadas = ids.filter((id) => de(id).confere === 'não confere')
  // With every claim denied, the report shows them as conjectures: an empty
  // report would hide what was tried.
  const todas = negadas.length === ids.length
  const saem = todas ? [] : negadas
  const finais = o.afirmacoes
    .filter((a) => !saem.includes(a.id))
    .map((a): Afirmacao => {
      const j = de(a.id)
      const contra = a.contra.filter((q) => j.contra[q]?.papel !== 'não se aplica')
      const favor = a.favor.filter((q) => !j.fora.includes(q))
      const forca = todas ? 'conjectura' : maisFraca(maisFraca(a.forca, j.forca), teto(reg, favor, o.fontes))
      const base = { ...a, favor, contra, papeis: j.contra, forca, nexo: j.nexo, rival: j.rival, limite: j.limite }
      return j.confere === 'confere' ? base : { ...base, nome: j.nome, texto: j.texto }
    })
  return { finais, julgadas, antes: o.afirmacoes, saem, faltantes }
}

/** The extracts against a claim, by what each one does to it. */
export function provasContra(cx: Cx, a: Afirmacao, leitor: (texto: string) => string): string[] {
  const nota = (q: string): string => (a.papeis?.[q] ? `: ${umaLinha(leitor(a.papeis[q].razao))}` : '')
  const grupo = (titulo: string, qs: readonly string[]): string[] => (qs.length ? provas(cx, titulo, qs, '', nota) : [])
  if (!a.contra.length) return provas(cx, tx('Contra'), [], tx('nenhum trecho encontrado'))
  return [
    ...grupo(tx('Contraria'), a.contra.filter((q) => a.papeis?.[q]?.papel === 'contraria')),
    ...grupo(tx('Limita'), a.contra.filter((q) => a.papeis?.[q]?.papel === 'limita')),
    ...grupo(tx('Contra'), a.contra.filter((q) => !a.papeis?.[q]))
  ]
}

/** The check as the notebook keeps it. */
export function conferenciaTexto(cx: Cx, c: Conferencia): string {
  const antes = (id: string): Afirmacao => c.antes.find((a) => a.id === id)!
  return [
    tx('### Conferência das afirmações finais com o corpus'),
    '',
    tabela([tx('Afirmação'), tx('Julgamento'), tx('Problema'), tx('Como era')], c.julgadas.map((j) => [j.id, j.confere, j.problema || '—', j.confere === 'confere' ? '—' : `${antes(j.id).nome}: ${antes(j.id).texto}`])),
    '',
    ...(c.saem.length ? [tx`**Saíram porque o corpus as desmente:** ${c.saem.join(', ')}`, ''] : []),
    ...c.julgadas.flatMap((j) => Object.entries(j.contra).map(([q, x]) => `- ${j.id}, ${excertoTexto(cx.reg, q)} — ${tv(x.papel)}: ${x.razao}`)),
    ...c.julgadas.flatMap((j) => j.fora.map((q) => tx`- ${j.id}, ${excertoTexto(cx.reg, q)} — saiu da lista a favor: não sustenta a afirmação`)),
    ''
  ].join('\n')
}

/** For the report and for who writes it. */
export const faltantesTexto = (c: Conferencia): string[] =>
  c.faltantes.length
    ? [tx('- **Falas que importam para a pergunta e que nenhum trecho da análise cobre:**'), ...c.faltantes.map((x) => `  - ${tx`“${x.texto}” (${x.arquivo}, linha ${x.linha})`}: ${umaLinha(x.porque)}`)]
    : []

/** What the report says of the check. */
export const conferenciaResumo = (c: Conferencia): string => {
  const mudaram = c.julgadas.filter((j) => j.confere !== 'confere' && !c.saem.includes(j.id)).length
  return tx`- **Conferência final:** o leitor independente comparou cada afirmação final com o corpus. Corrigidas ou reduzidas: ${mudaram}. Retiradas: ${c.saem.length}`
}

// ---------------------------------------------------------------- wording

/** A free text of the report, to read and to change. */
export type Campo = [nome: string, ler: () => string, mudar: (v: string) => void]
export interface Mudanca {
  campo: string
  antes: string
  depois: string
  motivo: string
}

export const mudancasCampo = (campos: readonly Campo[]) => arr(obj({ campo: um(campos.map(([k]) => k)), antes: s(tx('Cópia exata da frase.')), depois: s(tx('A frase corrigida; vazio apaga a frase.')), motivo: s() }))

/** Each change stands on its own: one that was not copied exactly, or that
 *  drops a citation from a sentence that stays, is left out without taking the
 *  good ones with it. */
export const lerMudancas = (cx: Cx, l: Leitor, campos: readonly Campo[]): Mudanca[] => {
  const refs = (y: string): string[] => [...y.matchAll(REFERENCIA)].map((r) => r[0])
  const lidas = l.itens('mudancas', 0, (x) => ({ campo: x.opcional('campo'), antes: x.opcional('antes'), depois: x.opcional('depois'), motivo: x.opcional('motivo') }))
  const boas = lidas.filter((m) => {
    const texto = campos.find(([k]) => k === m.campo)?.[1]()
    return !!texto && m.antes.length >= 8 && m.antes !== m.depois && texto.split(m.antes).length === 2 && (!m.depois || refs(m.antes).every((r) => refs(m.depois).includes(r))) && !problemasDeCitacao(cx.reg, m.depois).length
  })
  if (lidas.length && !boas.length) l.leve(tx('nenhuma das mudanças copia a frase como está no relatório e mantém as citações dela'))
  return boas
}

export function aplicarMudancas(campos: readonly Campo[], ms: readonly Mudanca[]): Mudanca[] {
  return ms.filter((m) => {
    const campo = campos.find(([k]) => k === m.campo)!
    const antes = campo[1]()
    // An earlier change may have taken the sentence with it.
    if (antes.split(m.antes).length !== 2) return false
    const depois = antes.replace(m.antes, () => m.depois).replace(/ {2,}/g, ' ').trim()
    if (!depois) return false
    campo[2](depois)
    return campo[1]() !== antes
  })
}

export const camposTexto = (campos: readonly Campo[]): string => campos.map(([k, ler]) => `## ${k}\n\n${ler()}`).join('\n\n')

/** An extract as the report shows it: the words and the place. */
export const trechoNoRelatorio = (cx: Cx, q: string): string => comCitacoes(cx.reg, `x {{${q}}}`).slice(2)
