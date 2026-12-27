/**
 * F2: coding block by block, and the joint revision of the codes.
 *
 * A block is closed in one of two ways: coded, with at least one excerpt
 * found word for word in it, or without material, with a reason that a second
 * reading by the evaluator (who does not see the first) confirms. The joint
 * revision then sees all codes at once, because the same idea read in two
 * blocks would otherwise keep two names.
 */
import { lugar, tv, tx } from '../idioma'
import type { CorpusBlock } from '../blocks'
import { doc, partes, REF, sistema, tabela, totalCorpus, type Cx } from './contexto'
import { arr, idExcerto, Leitor, n, obj, s, um, type Problemas } from './leitor'
import { juntos, type Quem } from './pedido'
import { janela, linhaDoPrograma, localizar, numeradas, parecido, type Codigo, type Excerto, type Registro } from './registro'
import { blocoTexto, codigosTabela, codigoTexto, corpusTexto, excertoTexto, registroTexto } from './textos'

/** Lines of the neighbouring blocks shown around a block, for context only. */
const VIZINHAS = 8

export type ExcertoLido = { arquivo: string } & Omit<Excerto, 'id' | 'fonte' | 'voz'>
export interface CodigoLido {
  rotulo: string
  nota: string
  /** Positions in `excertos`. */
  excertos: number[]
}
export interface Codificado {
  decisao: 'codificado' | 'sem_material'
  razao: string
  excertos: ExcertoLido[]
  codigos: CodigoLido[]
}

export const excertoCampos = () => ({
  id: s(tx('Um nome curto para ligar aos códigos: e1, e2…')),
  linha: n(tx('A linha em que o excerto começa.')),
  texto: s(tx('Cópia exata e contínua do corpus.')),
  falante: s(tx('Quem fala, como aparece no corpus; vazio se não houver.')),
  provocacao: s(tx('A pergunta ou fala a que responde, em poucas palavras; vazio se espontâneo.'))
})

/** Reads one excerpt and finds it in lines `de`..`ate` of the document. */
export function lerExcertoNovo(cx: Cx, l: Leitor, arquivo: string, de: number, ate: number, bloco?: string): ExcertoLido {
  const d = doc(cx, arquivo)
  const texto = l.texto('texto', 3)
  const linha = l.numero('linha')
  const a = localizar(d, de, ate, texto, linha)
  const base = { arquivo, falante: l.opcional('falante'), provocacao: l.opcional('provocacao'), ...(bloco ? { bloco } : {}) }
  const programa = a && a.texto.split('\n').some((x) => linhaDoPrograma(x))
  if (a && !programa) return { ...base, forma: 'literal', texto: a.texto, localizador: a.localizador, contexto: janela(d, a) }
  l.leve(
    programa
      ? tx('o excerto inclui uma linha entre colchetes escrita pelo programa; copie só a fala')
      : tx`o texto “${texto.slice(0, 120)}” não está nas linhas ${de}–${ate} de ${arquivo} como foi escrito; copie um trecho contínuo, sem cortes.${parecido(d, de, ate, texto)}`
  )
  const perto = linha !== null && linha >= de && linha <= ate ? linha : de
  return { ...base, forma: 'parafrase', texto, localizador: `linha ${perto}`, contexto: janela(d, { linha: perto, linhaFim: perto }) }
}

export const camposBloco = () => obj({
  decisao: um(['codificado', 'sem_material']),
  razao: s(tx('Se sem_material: por que nada no bloco importa para a pergunta. Se codificado: o que o bloco traz.')),
  excertos: arr(obj(excertoCampos())),
  codigos: arr(
    obj({
      rotulo: s(tx('Diz algo sobre o que o excerto faz ou significa; lido sozinho, ainda diz o que importa.')),
      nota: s(tx('O que no excerto justifica o rótulo e o que ele deixa de fora; semântico, latente ou os dois.')),
      excertos: arr(s(), tx('Os ids dos excertos deste código.'))
    })
  )
})

export function lerBloco(cx: Cx, b: CorpusBlock) {
  return (v: unknown, p: Problemas): Codificado => {
    const l = Leitor.de(v, p)
    const decisao = l.umDe('decisao', ['codificado', 'sem_material'] as const)
    const razao = l.texto('razao', decisao === 'sem_material' ? 40 : 1)
    if (decisao === 'sem_material') return { decisao, razao, excertos: [], codigos: [] }
    const ids: string[] = []
    const excertos = l.lista('excertos', 1).map((e) => {
      ids.push(e.texto('id').toLowerCase())
      return lerExcertoNovo(cx, e, b.arquivo, b.linha_inicio, b.linha_fim, b.bloco)
    })
    const codigos = l.itens('codigos', 1, (c): CodigoLido => {
      const refs = c.textos('excertos', 1).map((x) => ids.indexOf(x.toLowerCase()))
      if (refs.length && refs.every((i) => i < 0)) c.grave(tx('nenhum dos excertos citados está na lista de excertos'))
      else if (refs.includes(-1)) c.leve(tx('cita um excerto que não está na lista de excertos'))
      return { rotulo: c.texto('rotulo', 4), nota: c.texto('nota', 20), excertos: [...new Set(refs.filter((i) => i >= 0))] }
    })
    const usados = new Set(codigos.flatMap((c) => c.excertos))
    excertos.forEach((_, i) => {
      if (!usados.has(i)) l.leve(tx`o excerto ${ids[i]} não está em nenhum código`)
    })
    if (excertos.length && !excertos.some((e, i) => e.forma === 'literal' && usados.has(i))) {
      l.grave(tx('nenhum excerto deste bloco foi encontrado no corpus: um bloco codificado precisa de ao menos um excerto literal ligado a um código'))
    }
    return { decisao, razao, excertos, codigos }
  }
}

export function vizinhanca(cx: Cx, b: CorpusBlock): string {
  const d = doc(cx, b.arquivo)
  const antes = numeradas(d, b.linha_inicio - VIZINHAS, b.linha_inicio - 1)
  const depois = numeradas(d, b.linha_fim + 1, b.linha_fim + VIZINHAS)
  return [antes && tx`Antes do bloco:\n${antes}`, depois && tx`Depois do bloco:\n${depois}`].filter(Boolean).join('\n\n')
}

const secoesCodificar: [string, string][] = [
  ['SKILL.md', 'F2'],
  [`${REF}fundamentos-atr.md`, 'Código'],
  [`${REF}qualidade-analitica.md`, '2. Códigos'],
  [`${REF}rubrica-e-ancoras.md`, 'F2'],
  [`${REF}rubrica-e-ancoras.md`, 'Código'],
  [`${REF}evidencias-e-relato.md`, '3. Excertos']
]

export interface Codificador {
  quem: Quem
  prefixo: string
  funcao: string
  /** What the coder knows before the block: constitution and own notes. */
  base: (b: CorpusBlock) => [string, string][]
}

async function pedirBloco(cx: Cx, c: Codificador, b: CorpusBlock, conta: { feitos: number }, extra = ''): Promise<Codificado> {
  const papel = c.quem === 'rival' ? 'rival' : c.quem === 'avaliador' ? 'avaliador' : 'principal'
  const r = await cx.passos.pedir({
    chave: `${c.prefixo}.${b.bloco}`,
    quem: c.quem,
    funcao: c.funcao,
    fase: 'F2',
    sistema: await sistema(cx, papel, secoesCodificar),
    texto: partes(
      [
        tx('O que fazer'),
        tx`Codifique o bloco ${b.bloco}. Codifique tudo o que importa para a pergunta, do começo ao fim do bloco: o excerto pode ter vários códigos, e um código raro mas revelador fica. ` +
          tx('Procure também o que contradiz ou complica: hesitações, mudanças de posição, casos que não cabem. ') +
          tx('Escolha excertos com contexto suficiente para serem interpretados. ') +
          tx('Rótulo que caberia em quase qualquer fala, repete uma pergunta do roteiro ou é um par a favor/contra volta para o excerto. ') +
          tx('Só marque sem_material se nada no bloco importa para a pergunta.') +
          extra
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      ...c.base(b),
      [tx('Linhas vizinhas, só para contexto (não codifique)'), vizinhanca(cx, b)],
      [tx('Bloco a codificar'), blocoTexto(cx, b)]
    ),
    campos: camposBloco(),
    ler: lerBloco(cx, b),
    atividade: { kind: 'guided', step: 'code', block: b.bloco, count: { done: conta.feitos, total: cx.blocos.length } }
  })
  conta.feitos++
  return r
}

export interface BlocoFeito extends Codificado {
  bloco: CorpusBlock
  chave: string
  /** The second reading confirmed that the block has nothing for the question. */
  confirmado?: boolean
}

/** Codes every block at once and returns them in the corpus's order. */
export async function codificar(cx: Cx, c: Codificador, segundaLeitura: Codificador | null): Promise<BlocoFeito[]> {
  const conta = { feitos: 0 }
  return juntos(
    cx.blocos.map((b) => async (): Promise<BlocoFeito> => {
      const r = await pedirBloco(cx, c, b, conta)
      if (r.decisao === 'codificado' || !segundaLeitura) return { ...r, bloco: b, chave: `${c.prefixo}.${b.bloco}` }
      const s2 = await pedirBloco(cx, segundaLeitura, b, { feitos: conta.feitos })
      return s2.decisao === 'codificado'
        ? { ...s2, bloco: b, chave: `${segundaLeitura.prefixo}.${b.bloco}` }
        : { ...r, razao: r.razao, confirmado: true, bloco: b, chave: `${segundaLeitura.prefixo}.${b.bloco}` }
    })
  )
}

/** Puts the coded blocks in the record, in the corpus's order, so the ids do
 *  not depend on which request ended first. */
export function registrar(reg: Registro, feitos: BlocoFeito[]): void {
  for (const f of feitos) {
    const ids = f.excertos.map((e) => reg.novoExcerto(e).id)
    for (const c of f.codigos) reg.novoCodigo({ rotulo: c.rotulo, nota: c.nota, excertos: c.excertos.map((i) => ids[i]!) })
  }
}

// ---------------------------------------------------------------- revision

export interface Revisao {
  textos: Record<string, string>
  fundir: { codigos: string[]; destino: string; motivo: string }[]
  renomear: { codigo: string; rotulo: string; nota: string; motivo: string }[]
  dividir: { codigo: string; partes: { rotulo: string; nota: string; excertos: string[] }[]; motivo: string }[]
  recusar: { codigo: string; motivo: string }[]
}

const revisaoTextos = (): [string, string, string][] => [
  ['estrategia', tx('Estratégia'), tx('Orientação aplicada, granularidade e unidade prática de codificação, e o que mudou ao ver os códigos juntos.')],
  ['relacoes', tx('Relações percebidas entre códigos'), tx('Relações entre códigos e códigos próximos que precisam permanecer distintos, com a diferença.')],
  ['casos_dificeis', tx('Códigos raros e casos difíceis'), tx('Códigos raros que importam e trechos que não cabem em nenhuma hipótese de leitura.')],
  ['mudou', tx('O que a codificação mudou'), tx('O que a codificação mudou em relação à familiarização.')]
]

/** The record as text, with as much of it as fits: whole; without the
 *  excerpts' words, except those of the codes in `foco`; without them at all;
 *  or only the codes' names. */
export function registroCabe(cx: Cx, quem: Quem, reg: Registro, reserva: number, comSoltos = false, foco: readonly string[] = []): string {
  const livre = cx.passos.cabem(quem) - reserva
  const inteiro = registroTexto(reg, comSoltos)
  if (inteiro.length <= livre) return inteiro
  const aviso = tx('O registro completo não coube em um pedido ao modelo: em parte dos passos ele foi entregue com códigos, notas e identificadores, sem o texto dos excertos.')
  if (!cx.avisos.includes(aviso)) cx.avisos.push(aviso)
  const semExcertos = (c: Codigo): string => tx`${c.id} — ${c.rotulo}\n  nota: ${c.nota}\n  excertos: ${c.excertos.map((q) => `${q} (${lugar(reg.excerto(q)?.localizador ?? '')})`).join('; ')}`
  const texto = (inteiros: readonly string[]): string => reg.ativos.map((c) => (inteiros.includes(c.id) ? codigoTexto(reg, c) : semExcertos(c))).join('\n\n')
  for (const t of foco.length ? [texto(foco), texto([])] : [texto([])]) if (t.length <= livre) return t
  const soNomes = tx('O registro não coube em um pedido ao modelo nem sem o texto dos excertos: em parte dos passos ele foi entregue só com o nome dos códigos. O modelo lê pouco texto de cada vez para uma pesquisa deste tamanho; leia o relatório com cautela.')
  if (!cx.avisos.includes(soNomes)) cx.avisos.push(soNomes)
  return reg.ativos.map((c) => `${c.id} — ${c.rotulo}`).join('\n')
}

/** The corpus, when it fits together with `reserva` characters. */
export function corpusCabe(cx: Cx, quem: Quem, reserva: number, onde: string): string {
  if (totalCorpus(cx) * 1.15 + reserva <= cx.passos.cabem(quem)) return corpusTexto(cx)
  const aviso = tx`O corpus inteiro não coube no pedido de ${onde}; esse passo trabalhou com o registro de evidências e os memos.`
  if (!cx.avisos.includes(aviso)) cx.avisos.push(aviso)
  return ''
}

export async function revisar(cx: Cx, f0: string, sintese: string): Promise<Revisao> {
  const reg = cx.reg
  const r = await cx.passos.pedir<Revisao>({
    chave: 'F2.revisao',
    quem: 'principal',
    funcao: 'revisao',
    fase: 'F2',
    sistema: await sistema(cx, 'principal', secoesCodificar),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Os blocos foram codificados em separado, por você. Agora leia todos os códigos juntos e revise o conjunto: ' +
          'funda os que dizem a mesma coisa com nomes diferentes; renomeie os vagos; divida os que juntam significados diferentes; recuse os que não se sustentam no excerto. ' +
          'Preserve as diferenças que importam: dois códigos sobre o mesmo assunto não são o mesmo código. Código raro e revelador fica. ' +
          'Liste só as mudanças: o código que você não listar continua ativo como está. Nada é apagado; toda mudança tem motivo.')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Constituição analítica (F0)'), f0],
      [tx('Síntese da familiarização (F1)'), sintese],
      [tx('Códigos e excertos'), registroCabe(cx, 'principal', reg, f0.length + sintese.length + 30_000)]
    ),
    campos: obj({
      fundir: arr(obj({ codigos: arr(s(), tx('Os códigos que deixam de existir.')), destino: s(tx('O código ativo que fica com os excertos deles.')), motivo: s(tx('A ideia única que partilham.')) })),
      renomear: arr(obj({ codigo: s(), rotulo: s(tx('Rótulo novo.')), nota: s(tx('Nota interpretativa revista.')), motivo: s() }), tx('Vale também para o destino de uma fusão.')),
      dividir: arr(obj({ codigo: s(), partes: arr(obj({ rotulo: s(), nota: s(), excertos: arr(s(idExcerto())) })), motivo: s() })),
      recusar: arr(obj({ codigo: s(), motivo: s() })),
      ...Object.fromEntries(revisaoTextos().map(([k, , d]) => [k, s(d)]))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const existe = (x: Leitor, id: string): string => {
        if (reg.codigo(id)?.estado !== 'ativo') x.grave(tx`${id || tv('(vazio)')} não é um código ativo`)
        return id
      }
      const fundir = l.itens('fundir', 0, (x) => ({ codigos: x.ids('codigos', 1).map((c) => existe(x, c)), destino: existe(x, x.id('destino')), motivo: x.texto('motivo', 10) }))
      const dividir = l.itens('dividir', 0, (x) => {
        const codigo = existe(x, x.id('codigo'))
        const pedacos = x.lista('partes', 2).map((y) => ({ rotulo: y.texto('rotulo', 4), nota: y.texto('nota', 20), excertos: y.ids('excertos', 1) }))
        const dele = new Set(reg.codigo(codigo)?.excertos ?? [])
        for (const q of pedacos.flatMap((y) => y.excertos)) if (!dele.has(q)) x.grave(tx`${q} não é um excerto de ${codigo}`)
        return { codigo, partes: pedacos, motivo: x.texto('motivo', 10) }
      })
      const recusar = l.itens('recusar', 0, (x) => ({ codigo: existe(x, x.id('codigo')), motivo: x.texto('motivo', 10) }))
      const saem = [...fundir.flatMap((x) => x.codigos), ...dividir.map((x) => x.codigo), ...recusar.map((x) => x.codigo)]
      for (const id of new Set(saem)) if (saem.filter((x) => x === id).length > 1) l.grave(tx`${id} aparece em mais de uma mudança que o tira do conjunto`)
      for (const f of fundir) if (saem.includes(f.destino)) l.grave(tx`${f.destino} é destino de fusão e também sai do conjunto`)
      if (reg.ativos.length && saem.length >= reg.ativos.length && !dividir.length) l.grave(tx('as mudanças não deixam nenhum código ativo'))
      return {
        fundir,
        dividir,
        recusar,
        renomear: l.itens('renomear', 0, (x) => ({ codigo: existe(x, x.id('codigo')), rotulo: x.texto('rotulo', 4), nota: x.texto('nota', 20), motivo: x.texto('motivo', 10) })),
        textos: Object.fromEntries(revisaoTextos().map(([k]) => [k, l.texto(k, 20)]))
      }
    },
    atividade: { kind: 'guided', step: 'review' }
  })
  for (const x of r.renomear) Object.assign(reg.codigo(x.codigo)!, { rotulo: x.rotulo, nota: x.nota })
  for (const x of r.fundir) for (const id of x.codigos) reg.fundir(id, x.destino, x.motivo)
  for (const x of r.dividir) {
    const novos = x.partes.map((y) => reg.novoCodigo({ rotulo: y.rotulo, nota: y.nota, excertos: y.excertos, origem: [x.codigo] }).id)
    Object.assign(reg.codigo(x.codigo)!, { estado: 'recusado', justificativa: tx`dividido em ${novos.join(', ')}: ${x.motivo}` })
  }
  for (const x of r.recusar) Object.assign(reg.codigo(x.codigo)!, { estado: 'recusado', justificativa: x.motivo })
  return r
}

/** Second pass (Aprofundada): the blocks again with the revised codes, for
 *  what the first pass did not see. */
export async function segundaPassada(cx: Cx, f0: string): Promise<{ excertos: number; codigos: number }> {
  const reg = cx.reg
  const comNotas = reg.ativos.map((c) => `${c.id} — ${c.rotulo}: ${c.nota}`).join('\n')
  // The list goes with every block: it may take at most half of the request.
  const lista = comNotas.length <= cx.passos.cabem('principal') / 2 ? comNotas : reg.ativos.map((c) => `${c.id} — ${c.rotulo}`).join('\n')
  const conta = { feitos: 0 }
  const lidos = await juntos(
    cx.blocos.map((b) => async () => {
      const ja = reg.excertos.filter((e) => e.bloco === b.bloco).map((e) => excertoTexto(reg, e.id))
      const r = await cx.passos.pedir({
        chave: `F2.passada2.${b.bloco}`,
        quem: 'principal',
        funcao: 'codificacao',
        fase: 'F2',
        sistema: await sistema(cx, 'principal', secoesCodificar),
        texto: partes(
          [tx('O que fazer'), tx`Releia o bloco ${b.bloco} com os códigos já revistos e procure o que a primeira passada não viu: excertos que um código existente alcança, o que contraria um código, e significados que nenhum código nomeia. Não repita excerto já registrado. Se não houver nada a acrescentar, devolva a lista vazia e diga por quê.`],
          [tx('Pergunta de pesquisa'), cx.pedido.question],
          [tx('Constituição analítica (F0)'), f0],
          [tx('Códigos ativos'), lista],
          [tx('Excertos já registrados neste bloco'), ja.join('\n')],
          [tx('Bloco'), blocoTexto(cx, b)]
        ),
        campos: obj({
          razao: s(tx('O que a releitura acrescenta, ou por que não acrescenta.')),
          novos: arr(obj({ ...excertoCampos(), codigos: arr(s(), tx('IDs de códigos existentes que o excerto recebe.')), codigos_novos: arr(obj({ rotulo: s(), nota: s() })) }))
        }),
        ler: (v, p) => {
          const l = Leitor.de(v, p)
          l.texto('razao', 20)
          return l.itens('novos', 0, (x) => {
            const codigos = x.ids('codigos')
            for (const c of codigos) if (reg.codigo(c)?.estado !== 'ativo') x.grave(tx`${c} não é um código ativo`)
            const novos = x.lista('codigos_novos').map((y) => ({ rotulo: y.texto('rotulo', 4), nota: y.texto('nota', 20) }))
            if (!codigos.length && !novos.length) x.grave(tx('o excerto não recebeu código'))
            return { excerto: lerExcertoNovo(cx, x, b.arquivo, b.linha_inicio, b.linha_fim, b.bloco), codigos, novos }
          })
        },
        atividade: { kind: 'guided', step: 'recode', block: b.bloco, count: { done: conta.feitos, total: cx.blocos.length } }
      })
      conta.feitos++
      return r
    })
  )
  const antes = [reg.excertos.length, reg.codigos.length] as const
  for (const x of lidos.flat()) {
    const q = reg.novoExcerto(x.excerto).id
    for (const c of x.codigos) {
      const codigo = reg.codigo(c)!
      if (!codigo.excertos.includes(q)) codigo.excertos.push(q)
    }
    for (const c of x.novos) reg.novoCodigo({ ...c, excertos: [q] })
  }
  return { excertos: reg.excertos.length - antes[0], codigos: reg.codigos.length - antes[1] }
}

export function f2Texto(cx: Cx, feitos: BlocoFeito[], textos: Record<string, string>, r: Revisao, segunda: { excertos: number; codigos: number } | null, conferidas: { literais: number; exatos: number }, comExcertos = true): string {
  const reg = cx.reg
  const revisoes = [
    ...r.fundir.flatMap((x) => x.codigos.map((c) => [c, 'fundido', x.destino, x.motivo])),
    ...r.renomear.map((x) => [x.codigo, 'renomeado', x.rotulo, x.motivo]),
    ...r.dividir.map((x) => [x.codigo, 'dividido', x.partes.map((y) => y.rotulo).join('; '), x.motivo]),
    ...r.recusar.map((x) => [x.codigo, 'recusado', '', x.motivo])
  ]
  const parafrases = reg.excertos.filter((e) => e.forma === 'parafrase')
  return [
    tx('# F2 — Codificação reflexiva'),
    '',
    tx`Codificação bloco a bloco, em conversas separadas, seguida de revisão conjunta dos códigos${segunda ? tx(' e de uma segunda passada pelos blocos com os códigos revistos') : ''}.`,
    '',
    ...revisaoTextos().flatMap(([k, titulo]) => [`## ${titulo}`, '', textos[k]!, '']),
    tx('## Blocos'),
    '',
    tabela(
      [tx('Bloco'), tx('Fonte'), tx('Linhas'), tx('Decisão'), tx('Razão')],
      feitos.map((f) => [f.bloco.bloco, f.bloco.arquivo, `${f.bloco.linha_inicio}–${f.bloco.linha_fim}`, f.decisao === 'codificado' ? 'codificado' : tx('sem material, confirmado por segunda leitura'), f.razao])
    ),
    '',
    tx('## Conferência das citações'),
    '',
    tx`Excertos literais encontrados no corpus palavra por palavra: ${conferidas.exatos} de ${conferidas.literais}. Guardados como paráfrase, sem poder ser citados: ${parafrases.length}.`,
    ...(segunda ? ['', tx`A segunda passada acrescentou ${segunda.excertos} excerto(s) e ${segunda.codigos} código(s).`] : []),
    '',
    tx('## Códigos'),
    '',
    codigosTabela(reg),
    '',
    tx('## Revisões'),
    '',
    tabela([tx('Código inicial'), tx('Ação'), tx('Resultado'), tx('Motivo')], revisoes),
    '',
    ...(comExcertos ? [tx('## Excertos'), '', ...reg.excertos.map((e) => `- ${excertoTexto(reg, e.id)}`), ''] : [])
  ].join('\n')
}

