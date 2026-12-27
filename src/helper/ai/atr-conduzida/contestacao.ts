/**
 * F4: the challenge of the candidate themes.
 *
 * The order is what makes it a test: the challenger writes what would defeat
 * each theme knowing only its name, concept and claim; only then does it get
 * the record and the corpus and look for counter-evidence. The rival's map
 * is handed over after that, and the main analyst decides with everything at
 * hand. Every block is then read again against the revised map.
 */
import { tv, tx } from '../idioma'
import type { CorpusBlock } from '../blocks'
import { evento, horaDe, partes, REF, sistema, tabela, type Cx } from './contexto'
import { corpusCabe, lerExcertoNovo, registroCabe, type ExcertoLido } from './codificacao'
import { avisoLotes, distribuir, emLotes } from './distribuicao'
import { arr, idExcerto, Leitor, n, obj, s, um } from './leitor'
import { lerExcertos, lerTema, semAbertura, semRepetir, temaCampos, type TemaProposto } from './mudancas'
import { juntos } from './pedido'
import { esquecidos, novoTema, semDestino, MAPA_RIVAL, type Rival } from './temas'
import type { Registro, Tema } from './registro'
import { blocoTexto, excertoTexto, mapaTexto, temasTabela } from './textos'

export interface Condicao {
  tema: string
  queda: string
  fronteira: string
  absorcao: string
}
interface TesteTema {
  tema: string
  /** Excerpts of the record, by id, and new ones found in the corpus. */
  contra: string[]
  novos: ExcertoLido[]
  busca: string
  resultado: string
  semOTema: string
  perda: string
  critica: string
  decisao: string
}
export interface Contestacao {
  temas: TesteTema[]
  pares: { a: string; b: string; perda: string; excertos: string[]; decisao: 'fundir' | 'manter separados' }[]
  maisFraco: string
}
export interface Guarda {
  itens: { onde: string; perda: string; porque: string; tratamento: string; excertos: string[] }[]
}

const nomes = (temas: Tema[]): string => temas.map((t) => tx`## ${t.id} — ${t.nome}\nConceito organizador: ${t.conceito}\nEste tema argumenta que: ${t.afirmacao}`).join('\n\n')

const excertoCorpus = () => obj({
  arquivo: s(tx('O arquivo da fonte.')),
  linha: n(tx('A linha em que começa.')),
  texto: s(tx('Cópia exata e contínua do corpus.')),
  falante: s(tx('Quem fala; vazio se não houver.')),
  provocacao: s(tx('A que responde; vazio se espontâneo.'))
})
function lerDoCorpus(cx: Cx, l: Leitor): ExcertoLido | null {
  const nome = l.texto('arquivo').replace(/^.*\//, '')
  const d = cx.docs.find((x) => x.arquivo === nome || x.arquivo === `${nome}.txt`)
  if (!d) {
    l.grave(tx`fonte desconhecida: ${nome}`)
    return null
  }
  return lerExcertoNovo(cx, l, d.arquivo, 1, d.linhas.length)
}

export async function condicoes(cx: Cx): Promise<Condicao[]> {
  const temas = cx.reg.temasDe('candidato')
  return cx.passos.pedir<Condicao[]>({
    chave: 'F4.derrota',
    porItem: { condicoes: ['tema'] },
    quem: 'avaliador',
    funcao: 'contestador',
    fase: 'F4',
    sistema: await sistema(cx, 'avaliador', [
      [`${REF}contestabilidade-interpretativa.md`, 'Contestador'],
      [`${REF}rubrica-e-ancoras.md`, 'Contestação']
    ]),
    texto: partes(
      [tx('O que fazer'), tx('Você é o contestador. Antes de ver qualquer evidência, escreva para cada tema o que, se encontrado no corpus, o faria cair, perder a fronteira ou ser absorvido por outro. A condição precisa ser concreta o bastante para ser procurada nas falas. Condição que nenhum corpus poderia cumprir não serve.')],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Temas candidatos'), nomes(temas)]
    ),
    campos: obj({ condicoes: arr(obj({ tema: um(temas.map((t) => t.id), tx('Só o ID do tema.')), queda: s(tx('O que faria o tema cair.')), fronteira: s(tx('O que o faria perder a fronteira.')), absorcao: s(tx('O que o faria ser absorvido, e por qual tema.')) })) }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const out = l.lista('condicoes', 1).map((c) => ({ tema: c.tema('tema', temas), queda: c.texto('queda', 30), fronteira: c.texto('fronteira', 20), absorcao: c.texto('absorcao', 10) }))
      for (const t of temas) if (!out.some((c) => c.tema === t.id)) l.grave(tx`falta a condição de ${t.id}`)
      return out.filter((c) => temas.some((t) => t.id === c.tema))
    },
    atividade: { kind: 'guided', step: 'defeat' }
  })
}

const guardiaoTexto = () => tx('Aponte também o que a abstração apaga: linguagem situada, hesitação, ambivalência, mudança de posição, metáforas, experiências raras.')

export async function contestar(cx: Cx, conds: Condicao[], comGuarda: boolean): Promise<Contestacao & Guarda> {
  const temas = cx.reg.temasDe('candidato')
  const reg = cx.reg
  const mapa = nomes(temas)
  const registro = registroCabe(cx, 'avaliador', reg, 40_000)
  const corpus = corpusCabe(cx, 'avaliador', registro.length + mapa.length + 40_000, tx('contestação'))
  const codigosDe = temas.map((t) => `${t.id}: ${t.codigos.join(', ')}`).join('\n')
  const r = await cx.passos.pedir<Contestacao & Guarda>({
    chave: 'F4.contestacao',
    porItem: { temas: ['tema'] },
    quem: 'avaliador',
    funcao: 'contestador',
    fase: 'F4',
    sistema: await sistema(cx, 'avaliador', [
      ['SKILL.md', 'F4'],
      [`${REF}contestabilidade-interpretativa.md`, 'Os dois testes'],
      [`${REF}contestabilidade-interpretativa.md`, 'Contestador'],
      ...(comGuarda ? [[`${REF}contestabilidade-interpretativa.md`, 'Guardião experiencial'] as [string, string]] : [])
    ]),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Você é o contestador e já escreveu as condições de derrota abaixo. Agora procure no corpus o que mais tensiona cada tema, teste as condições e faça os testes de exclusão e de fusão. ' +
          'Elogio não é resposta. “Não encontrei” só vale com o registro de onde e como procurou. ' +
          'Contraevidência que já está no registro vai pelo identificador; a que não está, copie do corpus em novos_excertos.') +
          (comGuarda ? ` ${guardiaoTexto()}` : '')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Temas candidatos'), mapa],
      [tx('Condições de derrota que você escreveu'), conds.map((c) => tx`${c.tema}\n- cai se: ${c.queda}\n- perde a fronteira se: ${c.fronteira}\n- é absorvido se: ${c.absorcao}`).join('\n\n')],
      [tx('Códigos de cada tema'), codigosDe],
      [tx('Registro de evidências'), registro],
      [tx('Corpus'), corpus]
    ),
    campos: obj({
      temas: arr(
        obj({
          tema: um(temas.map((t) => t.id), tx('Só o ID do tema.')),
          contraevidencia: arr(s(idExcerto()), tx('IDs de excertos do registro que tensionam o tema.')),
          novos_excertos: arr(excertoCorpus(), tx('Contraevidência do corpus que não está no registro.')),
          busca: s(tx('Onde e como procurou.')),
          resultado: s(tx('A condição de derrota foi atingida? Em que medida, com quais excertos.')),
          sem_o_tema: s(tx('A resposta à pergunta reescrita sem o tema.')),
          perda: s(tx('O que se perde sem ele: argumento ou só extensão.')),
          critica: s(tx('A crítica mais forte.')),
          decisao_proposta: um(['manter', 'revisar', 'dividir', 'fundir', 'abandonar'])
        })
      ),
      pares: arr(obj({ tema_a: um(temas.map((t) => t.id)), tema_b: um(temas.map((t) => t.id)), perda: s(tx('O que se perderia ao fundir.')), excertos: arr(s(idExcerto()), tx('IDs que mostram a perda.')), decisao: um(['fundir', 'manter separados']) }), tx('Os pares vizinhos. Par sem perda demonstrada é fundido.')),
      mais_fraco: s(tx('O tema mais fraco e por quê.')),
      ...(comGuarda ? { residuos: arr(obj(residuoCampos()), tx('O que a abstração pode apagar.')) } : {})
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const testes = l.lista('temas', 1).map((t): TesteTema => {
        const contra = lerExcertos(t, reg, 'contraevidencia')
        const novos = t.itens('novos_excertos', 0, (x) => lerDoCorpus(cx, x)).filter((x): x is ExcertoLido => !!x)
        return {
          tema: t.tema('tema', temas),
          contra,
          novos,
          busca: t.texto('busca', contra.length + novos.length ? 10 : 40),
          resultado: t.texto('resultado', 30),
          semOTema: t.texto('sem_o_tema', 60),
          perda: t.texto('perda', 20),
          critica: t.texto('critica', 20),
          decisao: t.umDe('decisao_proposta', ['manter', 'revisar', 'dividir', 'fundir', 'abandonar'] as const)
        }
      })
      for (const t of temas) if (!testes.some((x) => x.tema === t.id)) l.grave(tx`falta o teste de ${t.id}`)
      const pares = l.itens('pares', temas.length > 1 ? 1 : 0, (x) => ({
        a: x.tema('tema_a', temas),
        b: x.tema('tema_b', temas),
        perda: x.texto('perda', 10),
        excertos: lerExcertos(x, reg, 'excertos'),
        decisao: x.umDe('decisao', ['fundir', 'manter separados'] as const)
      }))
      for (const x of pares) if (x.decisao === 'manter separados' && !x.excertos.length) l.leve(tx`o par ${x.a}/${x.b} fica separado sem nenhum excerto que mostre a perda`)
      return { temas: testes.filter((x) => temas.some((t) => t.id === x.tema)), pares, maisFraco: l.texto('mais_fraco', 30), itens: comGuarda ? lerResiduos(l, reg) : [] }
    },
    atividade: { kind: 'guided', step: 'challenge' }
  })
  return r
}

const residuoCampos = () => ({ onde: s(tx('O tema ou código em que a perda acontece.')), perda: s(tx('O que se perde.')), porque: s(tx('Por que importa.')), excertos: arr(s(idExcerto()), tx('IDs do registro.')), tratamento: s(tx('reincorporar, preservar como tensão, deslocar ou excluir, e como.')) })
const lerResiduos = (l: Leitor, reg: Registro): Guarda['itens'] =>
  l.itens('residuos', 0, (x) => ({ onde: x.texto('onde'), perda: x.texto('perda', 10), porque: x.opcional('porque'), tratamento: x.opcional('tratamento'), excertos: lerExcertos(x, reg, 'excertos') }))

/** The guardian on its own (Aprofundada). */
export async function guardar(cx: Cx): Promise<Guarda> {
  const temas = cx.reg.temasDe('candidato')
  return cx.passos.pedir<Guarda>({
    chave: 'F4.guardiao',
    quem: 'avaliador',
    funcao: 'guardiao',
    fase: 'F4',
    sistema: await sistema(cx, 'avaliador', [
      [`${REF}contestabilidade-interpretativa.md`, 'Guardião experiencial'],
      [`${REF}contestabilidade-interpretativa.md`, '4. Resíduo']
    ]),
    texto: partes(
      [tx('O que fazer'), tx`Você é o guardião experiencial. ${guardiaoTexto()} Para cada perda, diga onde ela acontece, por que importa e que tratamento propõe.`],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Temas candidatos'), nomes(temas)],
      [tx('Registro de evidências'), registroCabe(cx, 'avaliador', cx.reg, 40_000, true)]
    ),
    campos: obj({ residuos: arr(obj(residuoCampos())) }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      l.lista('residuos', 1)
      return { itens: lerResiduos(l, cx.reg) }
    },
    atividade: { kind: 'guided', step: 'guardian' }
  })
}

// ---------------------------------------------------------------- decision

export interface Decisao {
  comparacao: { questao: string; principal: string; rival: string; julgamento: string }[]
  decisoes: { tema: string; decisao: string; razao: string; preservado: string; recusado: string }[]
  temas: TemaProposto[]
  compartilhados: { codigo: string; razao: string }[]
  fora: { codigo: string; razao: string }[]
  resposta: string
  efeito: string
}

const QUESTOES = ['resposta à pergunta', 'riqueza interpretativa', 'conservação experiencial', 'coerência e fronteiras', 'lastro no corpus']

/** Every active code in a theme or left out with a reason; a code in two
 *  themes with a reason. The auditor asks the same of the record. */
export function conferirAlocacao(l: Leitor, reg: Registro, temas: TemaProposto[], fora: { codigo: string; razao: string }[], compartilhados: { codigo: string; razao: string }[]): void {
  const usos = new Map<string, number>()
  for (const t of temas) for (const c of t.codigos) usos.set(c, (usos.get(c) ?? 0) + 1)
  const faltam = reg.ativos.filter((c) => !usos.has(c.id) && !fora.some((x) => x.codigo === c.id)).map((c) => c.id)
  if (!emLotes(reg)) fora.push(...esquecidos(l, reg.ativos.length, faltam, tx`códigos ativos sem tema final e sem razão para ficar fora: ${faltam.join(', ')}`, semDestino()))
  const semRazao = [...usos].filter(([c, k]) => k > 1 && !compartilhados.some((x) => x.codigo === c)).map(([c]) => c)
  compartilhados.push(...esquecidos(l, reg.ativos.length, semRazao, tx`códigos em mais de um tema final sem razão em compartilhados: ${semRazao.join(', ')}`, tx('o analista pôs este código em mais de um tema sem dizer por quê')))
}

export async function decidir(cx: Cx, conds: Condicao[], ct: Contestacao, guarda: Guarda, rival: Rival): Promise<Decisao> {
  const reg = cx.reg
  const cands = reg.temasDe('candidato')
  evento(cx, horaDe(cx, 'F4.contestacao'), tx('a contestação foi concluída; o programa liberou o mapa do rival ao analista principal'))
  const textoCt = contestacaoTexto(reg, ct, conds)
  const guardaTexto = guarda.itens.map((x) => tx`- ${x.onde}: ${x.perda} (${x.excertos.join(', ')}) — ${x.porque} Tratamento proposto: ${x.tratamento}`).join('\n')
  const reserva = textoCt.length + guardaTexto.length + rival.texto.length + 60_000
  const d = await cx.passos.pedir<Decisao>({
    chave: 'F4.decisao',
    porItem: { codigos_fora: ['codigo'], compartilhados: ['codigo'] },
    quem: 'principal',
    funcao: 'integrador',
    fase: 'F4',
    sistema: await sistema(cx, 'principal', [
      ['SKILL.md', 'F4'],
      [`${REF}contestabilidade-interpretativa.md`, 'Integrador'],
      [`${REF}contestabilidade-interpretativa.md`, 'Sem orçamento de temas'],
      [`${REF}rubrica-e-ancoras.md`, 'F4'],
      [`${REF}qualidade-analitica.md`, '3. Temas']
    ]),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Compare o seu mapa com o do analista rival, argumento contra argumento e sem votação, considere a contestação e decida cada tema candidato: manter, revisar, dividir, fundir ou abandonar. ' +
          'Para cada “manter”, diga com excertos por que a condição de derrota não foi atingida. O que o rival viu e você não viu pode entrar, desde que os seus códigos o sustentem. ' +
          'Par sem perda demonstrada é fundido; fundir só para reduzir o número é proibido. ' +
          'Depois escreva o mapa revisado inteiro, com todos os temas finais. Os identificadores do mapa rival são do registro dele: não os use nos seus temas.') + avisoLotes(reg)
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Seus temas candidatos'), mapaTexto(reg, cands)],
      [tx('Contestação'), textoCt],
      [tx('Perdas apontadas'), guardaTexto],
      [tx('Mapa do analista rival'), rival.texto],
      [tx('Seu registro de evidências'), registroCabe(cx, 'principal', reg, reserva)]
    ),
    campos: obj({
      comparacao: arr(obj({ questao: um(QUESTOES), principal: s(), rival: s(), julgamento: s() })),
      decisoes: arr(obj({ tema: um(cands.map((t) => t.id), tx('Só o ID do tema candidato.')), decisao: um(['manter', 'revisar', 'dividir', 'fundir', 'abandonar']), razao: s(tx('Com excertos.')), preservado: s(tx('Elementos preservados.')), recusado: s(tx('Elementos recusados.')) })),
      temas_finais: arr(obj({ ...temaCampos(), origem: arr(s(), tx('IDs dos temas candidatos de que vem; vazio se nasceu na contestação.')) })),
      compartilhados: arr(obj({ codigo: s(), razao: s(tx('Por que o código sustenta mais de um tema.')) }), tx('Códigos que ficam em mais de um tema final.')),
      codigos_fora: arr(obj({ codigo: s(), razao: s(tx('Por que fica como resíduo.')) })),
      resposta: s(tx('A resposta geral à pergunta com o mapa revisado.')),
      efeito: s(tx('O que a contestação mudou no mapa e o que ficou incerto.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const temas = l.lista('temas_finais', 1).map((t) => lerTema(t, reg, cands.map((c) => c.id)))
      semRepetir(l, temas)
      const fora = l.lista('codigos_fora').map((x) => ({ codigo: x.id('codigo'), razao: x.texto('razao', 10) }))
      const compartilhados = l.lista('compartilhados').map((x) => ({ codigo: x.id('codigo'), razao: x.texto('razao', 10) }))
      conferirAlocacao(l, reg, temas, fora, compartilhados)
      const decisoes = l.lista('decisoes', 1).map((x) => ({
        tema: x.tema('tema', cands),
        decisao: x.umDe('decisao', ['manter', 'revisar', 'dividir', 'fundir', 'abandonar'] as const) as string,
        razao: x.texto('razao', 30),
        preservado: x.opcional('preservado'),
        recusado: x.opcional('recusado')
      }))
      for (const c of cands) if (!decisoes.some((x) => x.tema === c.id)) l.grave(tx`falta a decisão sobre ${c.id}`)
      const comparacao = l.lista('comparacao', 1).map((x) => ({ questao: x.umDe('questao', QUESTOES), principal: x.texto('principal'), rival: x.texto('rival'), julgamento: x.texto('julgamento', 10) }))
      for (const q of QUESTOES) if (!comparacao.some((x) => x.questao === q)) l.grave(tx`falta comparar: ${tv(q)}`)
      return { comparacao, decisoes, temas, compartilhados, fora, resposta: l.texto('resposta', 80), efeito: l.texto('efeito', 30) }
    },
    atividade: { kind: 'guided', step: 'decide' }
  })
  await distribuir(cx, 'principal', reg, 'F4.decisao', 'F4', d.temas, d.fora)
  evento(cx, horaDe(cx, 'F4.decisao'), tx`o analista principal comparou os mapas; foi a primeira conversa dele a receber ${MAPA_RIVAL}`)
  for (const t of d.temas) novoTema(reg, 'final', t)
  for (const x of d.compartilhados) {
    const c = reg.destinoFinal(x.codigo)
    if (c) c.compartilhado = x.razao
  }
  for (const x of d.fora) {
    const c = reg.codigo(x.codigo)
    if (c?.estado === 'ativo' && !reg.temasDe('final').some((t) => t.codigos.includes(c.id))) Object.assign(c, { estado: 'residuo', justificativa: x.razao })
  }
  return d
}

// ---------------------------------------------------------------- rereading

export interface Releitura {
  bloco: string
  decisao: 'coberto' | 'nao_representado'
  razao: string
  itens: (ExcertoLido & { porque: string })[]
}

export async function reler(cx: Cx): Promise<Releitura[]> {
  const mapa = nomes(cx.reg.temasDe('final'))
  const conta = { feitos: 0 }
  return juntos(
    cx.blocos.map((b: CorpusBlock) => async () => {
      const reg = cx.reg
      const daqui = reg.excertos.filter((e) => reg.fontes.find((f) => f.id === e.fonte)?.arquivo === b.arquivo && linhaDe(e.localizador) >= b.linha_inicio && linhaDe(e.localizador) <= b.linha_fim)
      const r = await cx.passos.pedir<Releitura>({
        chave: `F4.releitura.${b.bloco}`,
        quem: 'avaliador',
        funcao: 'releitura',
        fase: 'F4',
        sistema: await sistema(cx, 'avaliador', [['SKILL.md', 'F4'], [`${REF}contestabilidade-interpretativa.md`, '4. Resíduo']]),
        texto: partes(
          [tx('O que fazer'), tx`Releia o bloco ${b.bloco} contra o mapa de temas revisado. Há algo que importa para a pergunta e que nenhum tema representa? Se houver, copie o excerto e diga por que importa. Excerto que já sustenta um tema não entra. Se o mapa dá conta do bloco, a decisão é coberto e a razão diz por quê.`],
          [tx('Pergunta de pesquisa'), cx.pedido.question],
          [tx('Mapa revisado'), mapa],
          [tx('Excertos deste bloco que já estão no registro'), daqui.map((e) => excertoTexto(reg, e.id)).join('\n')],
          [tx('Bloco'), blocoTexto(cx, b)]
        ),
        campos: obj({
          decisao: um(['coberto', 'nao_representado']),
          razao: s(),
          itens: arr(obj({ linha: n(), texto: s(tx('Cópia exata e contínua do corpus.')), falante: s(), provocacao: s(), porque: s(tx('Por que importa.')) }))
        }),
        ler: (v, p) => {
          const l = Leitor.de(v, p)
          const decisao = l.umDe('decisao', ['coberto', 'nao_representado'] as const)
          const itens = l.lista('itens', decisao === 'nao_representado' ? 1 : 0).map((x) => ({ ...lerExcertoNovo(cx, x, b.arquivo, b.linha_inicio, b.linha_fim, b.bloco), porque: x.texto('porque', 10) }))
          return { bloco: b.bloco, decisao, razao: l.texto('razao', 20), itens: decisao === 'coberto' ? [] : itens }
        },
        atividade: { kind: 'guided', step: 'reread', block: b.bloco, count: { done: conta.feitos, total: cx.blocos.length } }
      })
      conta.feitos++
      return r
    })
  )
}

const linhaDe = (localizador: string): number => Number(/\d+/.exec(localizador)?.[0] ?? 0)

export interface Tratado {
  excerto: string
  porque: string
  tratamento: string
  incorporado: boolean
}

/** The main analyst's decision about what the map leaves out: into a theme,
 *  through a code, or kept as not represented with the reason. */
export async function tratar(cx: Cx, releituras: Releitura[]): Promise<Tratado[]> {
  const reg = cx.reg
  const vistos = new Set<string>()
  const achados: { id: string; porque: string }[] = []
  for (const x of releituras.flatMap((r) => r.itens)) {
    const { porque, ...e } = x
    const id = reg.novoExcerto(e).id
    const jaSustenta = reg.temasDe('final').some((t) => reg.sustentam(t).has(id))
    if (jaSustenta || vistos.has(id)) continue
    vistos.add(id)
    achados.push({ id, porque })
  }
  if (!achados.length) return []
  const finais = reg.temasDe('final')
  const r = await cx.passos.pedir({
    chave: 'F4.final',
    quem: 'principal',
    funcao: 'integrador',
    fase: 'F4',
    sistema: await sistema(cx, 'principal', [['SKILL.md', 'F4'], [`${REF}contestabilidade-interpretativa.md`, '4. Resíduo']]),
    texto: partes(
      [tx('O que fazer'), tx('Uma releitura do corpus encontrou os excertos abaixo, que nenhum tema final representa. Decida cada um: incorporar (por um código existente ou por um código novo em um tema) ou manter fora, com a razão. Incorporar o que contraria um tema torna o tema melhor; diga então o que muda na afirmação. Não force a entrada do que não cabe.')],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Mapa final'), mapaTexto(reg, finais)],
      [tx('Excertos não representados'), achados.map((a) => tx`${excertoTexto(reg, a.id)}\n  por que importa: ${a.porque}`).join('\n')]
    ),
    campos: obj({
      itens: arr(
        obj({
          excerto: s(tx('ID do excerto.')),
          decisao: um(['incorporar', 'manter fora']),
          codigo: s(tx('Ao incorporar: o ID do código existente; vazio se for código novo.')),
          codigo_novo: s(tx('Rótulo do código novo; vazio se não for.')),
          nota: s(tx('Nota do código novo; vazio se não for.')),
          tema: s(tx('O tema final em que o código novo entra; vazio se não for.')),
          razao: s()
        })
      ),
      afirmacoes: arr(obj({ tema: s(), afirmacao: s(tx('A afirmação reescrita inteira.')), motivo: s() }), tx('Só dos temas cuja afirmação muda.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const itens = l.lista('itens', 1).map((x) => {
        const o = { excerto: reg.excertoEm(x.texto('excerto')), incorporar: x.umDe('decisao', ['incorporar', 'manter fora'] as const) === 'incorporar', codigo: x.idOpcional('codigo'), rotulo: x.opcional('codigo_novo'), nota: x.opcional('nota'), tema: x.idOpcional('tema'), razao: x.texto('razao', 15) }
        if (o.incorporar) {
          if (o.codigo ? !reg.destinoFinal(o.codigo) : !(o.rotulo && o.nota && finais.some((t) => t.id === o.tema))) x.grave(tx('para incorporar, dê um código ativo, ou rótulo, nota e tema de um código novo'))
        }
        return o
      })
      for (const a of achados) if (!itens.some((x) => x.excerto === a.id)) l.grave(tx`falta decidir ${a.id}`)
      const afirmacoes = l.lista('afirmacoes').map((x) => ({ tema: x.tema('tema', finais), afirmacao: x.texto('afirmacao', 30), motivo: x.texto('motivo') }))
      for (const a of afirmacoes) if (!finais.some((t) => t.id === a.tema)) l.grave(tx`tema desconhecido: ${a.tema}`)
      return { itens: itens.filter((x) => achados.some((a) => a.id === x.excerto)), afirmacoes }
    },
    atividade: { kind: 'guided', step: 'decide' }
  })
  for (const a of r.afirmacoes) reg.tema(a.tema)!.afirmacao = semAbertura(a.afirmacao)
  return r.itens.map((x): Tratado => {
    const porque = achados.find((a) => a.id === x.excerto)!.porque
    if (!x.incorporar) {
      reg.naoRepresentados.push({ id: `N${reg.naoRepresentados.length + 1}`, excerto: x.excerto, tratamento: x.razao })
      return { excerto: x.excerto, porque, tratamento: tx`mantido fora: ${x.razao}`, incorporado: false }
    }
    let codigo = x.codigo ? reg.destinoFinal(x.codigo)! : undefined
    if (codigo) {
      if (!codigo.excertos.includes(x.excerto)) codigo.excertos.push(x.excerto)
    } else {
      codigo = reg.novoCodigo({ rotulo: x.rotulo, nota: x.nota, excertos: [x.excerto] })
      reg.tema(x.tema)!.codigos.push(codigo.id)
    }
    return { excerto: x.excerto, porque, tratamento: tx`incorporado em ${codigo.id}: ${x.razao}`, incorporado: true }
  })
}

// ---------------------------------------------------------------- files

function contestacaoTexto(reg: Registro, ct: Contestacao, conds: Condicao[]): string {
  const nome = (id: string): string => `${id} — ${reg.tema(id)?.nome ?? ''}`
  return [
    ...ct.temas.map((t) => {
      const c = conds.find((x) => x.tema === t.tema)!
      return [
        `### ${nome(t.tema)}`,
        '',
        tx`- Condição de derrota, escrita pelo contestador antes de ver as evidências: ${c.queda}`,
        tx`- Condição de perda da fronteira: ${c.fronteira}`,
        tx`- Condição de absorção: ${c.absorcao}`,
        tx`- Contraevidência: ${t.contra.length ? t.contra.map((q) => excertoTexto(reg, q)).join('; ') : tx('nenhum excerto encontrado')}`,
        tx`- Onde e como se procurou: ${t.busca}`,
        tx`- Resultado do teste da condição: ${tv(t.resultado)}`,
        tx`- Teste de exclusão, a resposta sem este tema: ${t.semOTema}`,
        tx`- O que se perde sem ele: ${t.perda}`,
        tx`- Crítica mais forte: ${t.critica}`,
        tx`- Decisão proposta pelo contestador: ${tv(t.decisao)}`
      ].join('\n')
    }),
    tx`### Teste de fusão\n\n${tabela([tx('Par de temas'), tx('O que se perderia ao fundir'), tx('Excertos'), tx('Proposta')], ct.pares.map((x) => [[x.a, x.b].join(tx(' e ')), x.perda, x.excertos.join(', '), tv(x.decisao)]))}`,
    tx`Tema mais fraco, segundo o contestador: ${ct.maisFraco}`
  ].join('\n\n')
}

/** Adds the counter-evidence found in the corpus to the record and to the
 *  candidate themes it tensions. */
export function registrarContra(reg: Registro, ct: Contestacao): void {
  for (const t of ct.temas) {
    t.contra = [...new Set([...t.contra, ...t.novos.map((e) => reg.novoExcerto(e).id)])]
    const tema = reg.tema(t.tema)!
    tema.tensoes = [...new Set([...tema.tensoes, ...t.contra])]
    tema.busca_contraevidencia = t.busca
  }
}

/** A final theme that kept one candidate's evidence keeps what tensioned it. */
export function herdarContra(reg: Registro): void {
  for (const t of reg.temasDe('final')) {
    const origens = (t.origem ?? []).map((o) => reg.tema(o)).filter((x): x is Tema => !!x)
    if (!t.tensoes.length) t.tensoes = [...new Set(origens.flatMap((o) => o.tensoes))]
    t.busca_contraevidencia ??= origens.map((o) => o.busca_contraevidencia).filter(Boolean).join(' ') || undefined
  }
}

export interface F4 {
  conds: Condicao[]
  ct: Contestacao
  guarda: Guarda
  d: Decisao
  releituras: Releitura[]
  tratados: Tratado[]
}

export function f4Texto(cx: Cx, x: F4, textos: Record<string, string>, rival: Rival, efeito: string): string {
  const reg = cx.reg
  return [
    tx('# F4 — Contestação e revisão'),
    '',
    tx('## Configuração da rodada'),
    '',
    tx`- Nível: ${cx.pedido.depth === 'aprofundada' ? tx('Aprofundada') : tx('Essencial')}${cx.passos.isolamento === 'nenhum' ? tx('; papéis diferentes na mesma conversa.') : tx('; perfil isolado, cada função em conversa própria.')}`,
    cx.passos.isolamento === 'nenhum' ? tx('- Estatuto da rival: independência não garantida, porque uma mesma conversa do aplicativo de IA fez papéis diferentes.') : tx('- Estatuto da rival: independente. A trilha do que ela recebeu e de quando o mapa foi liberado está em `programa/trilha-independencia.md`.'),
    tx('- Condições de derrota escritas pelo contestador, que só tinha nome, conceito e afirmação de cada tema.'),
    '',
    tx('## Mapa rival'),
    '',
    tx`Resposta geral da rival: ${rival.mapa.resposta}`,
    '',
    tabela([tx('Tema rival'), tx('Nome'), tx('Conceito organizador'), tx('Afirmação')], rival.reg.temasDe('candidato').map((t) => [t.id, t.nome, t.conceito, t.afirmacao])),
    '',
    tx('## Comparação sem votação'),
    '',
    tabela([tx('Questão'), tx('Mapa principal'), tx('Mapa rival'), tx('Julgamento do integrador')], x.d.comparacao.map((c) => [tv(c.questao), c.principal, c.rival, c.julgamento])),
    '',
    tx('## Auditoria adversarial por tema'),
    '',
    contestacaoTexto(reg, x.ct, x.conds),
    '',
    tx('## O que a abstração pode apagar'),
    '',
    tabela([tx('Onde'), tx('O que se perde'), tx('Por que importa'), tx('Excertos'), tx('Tratamento proposto')], x.guarda.itens.map((g) => [g.onde, g.perda, g.porque, g.excertos.join(', '), g.tratamento])),
    '',
    tx('## Decisões do integrador'),
    '',
    tabela([tx('Tema candidato'), tx('Decisão'), tx('Razão'), tx('Preservado'), tx('Recusado')], x.d.decisoes.map((d) => [d.tema, tv(d.decisao), d.razao, d.preservado, d.recusado])),
    '',
    tx('## Mapa revisado'),
    '',
    textos.resposta!,
    '',
    temasTabela(reg.temasDe('final')),
    '',
    mapaTexto(reg, reg.temasDe('final')),
    '',
    tx('## Releitura do corpus contra o mapa revisado'),
    '',
    tabela([tx('Bloco'), tx('Decisão'), tx('Razão')], x.releituras.map((r) => [r.bloco, r.decisao === 'coberto' ? tv('coberto') : tx('há material não representado'), r.razao])),
    '',
    tabela([tx('Excerto'), tx('Por que importa'), tx('Tratamento')], x.tratados.map((t) => [excertoTexto(reg, t.excerto), t.porque, t.tratamento])),
    '',
    tx('## Efeito da contestação'),
    '',
    tx`Calculado pelo auditor: ${tv(efeito) || tx('ainda não calculado')}.`,
    '',
    textos.efeito!,
    ''
  ].join('\n')
}
