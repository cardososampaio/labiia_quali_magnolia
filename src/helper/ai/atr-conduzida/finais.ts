/**
 * F5: the passports of the final themes, the destination of each reading
 * hypothesis, and the adequacy check, in which an evaluator says whether each
 * anchor sustains its claim without knowing the theme's name.
 */
import { lugar, tv, tx } from '../idioma'
import { doc, partes, REF, sistema, tabela, type Cx } from './contexto'
import { registroCabe } from './codificacao'
import type { F4 } from './contestacao'
import { arr, idExcerto, Leitor, n, obj, s, um } from './leitor'
import { lerExcertos } from './mudancas'
import { juntos } from './pedido'
import { numeradas, type Tema } from './registro'
import { excertoTexto, mapaTexto, temasTabela } from './textos'
import type { Rival } from './temas'

export interface Par {
  tema: string
  excerto: string
  afirmacao: string
}
export interface Passaporte {
  tema: string
  ancoras: { excerto: string; afirmacao: string; faz: string }[]
  decisiva: string[]
  tensoes: string[]
  busca: string
  historia: string
  rival: string
  residuo: string
  tratamento: string
  incerteza: string
}
export interface F5 {
  narrativa: string
  passaportes: Passaporte[]
  relacoes: { par: string; relacao: string; diferenca: string }[]
  adequacao: (Par & { resposta: string; razao: string; acao: string })[]
}

const RESPOSTAS = ['sustenta', 'tensiona', 'não se relaciona'] as const

export async function passaportes(cx: Cx, f4: F4, rival: Rival, sintese: string): Promise<F5> {
  const reg = cx.reg
  const finais = reg.temasDe('final')
  const contexto = f4.d.decisoes.map((d) => `- ${d.tema}: ${tv(d.decisao)}. ${d.razao}`).join('\n')
  const rivalNomes = rival.reg.temasDe('candidato').map((t) => `- ${t.nome}: ${t.afirmacao}`).join('\n')
  const base = {
    quem: 'principal' as const,
    funcao: 'passaportes',
    fase: 'F5',
    sistema: await sistema(cx, 'principal', [
      ['SKILL.md', 'F5'],
      [`${REF}contestabilidade-interpretativa.md`, '5. Passaporte'],
      [`${REF}evidencias-e-relato.md`, '4. Distribuição'],
      [`${REF}rubrica-e-ancoras.md`, 'F3 e F5'],
      [`${REF}execucao-e-isolamento.md`, '8. Hipóteses']
    ]),
    atividade: { kind: 'guided' as const, step: 'passports' as const }
  }
  // The same opening in every request; what each one has to do comes last.
  const material = (foco: string[]): [string, string][] => [
    [tx('Pergunta de pesquisa'), cx.pedido.question],
    [tx('Temas finais'), mapaTexto(reg, finais)],
    [tx('Decisões da contestação'), contexto],
    [tx('Temas do analista rival'), rivalNomes],
    [tx('Síntese da familiarização'), sintese],
    // When the record does not fit whole, the excerpts of the theme still go
    // with their words: an anchor is chosen by what it says.
    [tx('Registro de evidências'), registroCabe(cx, 'principal', reg, sintese.length + 60_000, false, foco)]
  ]
  // One conversation per theme, at the same time: each theme gets the whole
  // attention of its request, and the step takes as long as one passport.
  const passaporte = (alvo: Tema): Promise<Passaporte> =>
    cx.passos.pedir<Passaporte>({
      ...base,
      chave: `F5.passaporte.${alvo.id}`,
      texto: partes(...material(alvo.codigos), [
        tx('O que fazer'),
        tx`Escreva o passaporte de um só tema final: ${alvo.id} — ${alvo.nome}. Os outros temas estão no mapa para você marcar a fronteira; cada um tem o seu passaporte. ` +
          tx('Âncora é excerto literal do registro que carrega sozinho a afirmação que você lhe atribui: um avaliador vai receber só o excerto e a afirmação, sem o tema. Escreva a afirmação no tamanho do que o excerto mostra. ') +
          tx('Prefira âncoras de fontes ou falantes diferentes, com seis palavras ou mais. Traga os excertos que tensionam o tema.')
      ]),
      campos: obj({
        ancoras: arr(obj({ excerto: s(tx`${idExcerto()} Só o ID de um excerto literal, sem o texto.`), afirmacao: s(tx('A afirmação que este excerto sustenta sozinho.')), faz: s(tx('O que o excerto faz no argumento.')) }), tx('Duas ou mais, salvo se o registro só tiver uma.')),
        evidencia_decisiva: arr(s(idExcerto()), tx('IDs dos excertos literais que decidiram entre esta leitura e a rival.')),
        tensoes: arr(s(idExcerto()), tx('IDs dos excertos que tensionam o tema; vazio se nenhum.')),
        busca_contraevidencia: s(tx('Onde e como se procurou o que contraria o tema.')),
        historia: s(tx('A história do tema e o que mudou depois da contestação.')),
        rival_mais_forte: s(tx('A interpretação rival mais forte para o mesmo material.')),
        residuo: s(tx('O que o tema não carrega.')),
        tratamento_residuo: s(tx('reincorporado, preservado como tensão, deslocado ou excluído com justificativa.')),
        incerteza: s(tx('Zona de incerteza.'))
      }),
      ler: (v, p) => {
        const x = Leitor.de(v, p)
        const ancoras = x.itens('ancoras', 1, (a) => {
          const excerto = reg.excertoEm(a.texto('excerto'))
          if (!reg.literal(excerto)) a.grave(tx`${excerto} não é um excerto literal do registro`)
          return { excerto, afirmacao: a.texto('afirmacao', 20), faz: a.texto('faz', 15) }
        })
        const possiveis = [...reg.sustentam(alvo)].filter((q) => reg.literal(q)).length
        if (ancoras.length === 1 && possiveis > 1) x.leve(tx`${alvo.id} tem uma âncora só`)
        const busca = x.opcional('busca_contraevidencia')
        const tensoes = lerExcertos(x, reg, 'tensoes')
        if (!tensoes.length && busca.length < 20) x.grave(tx('sem excerto que tensione o tema, diga onde e como procurou'))
        return {
          tema: alvo.id,
          ancoras,
          tensoes,
          busca,
          decisiva: lerExcertos(x, reg, 'evidencia_decisiva', 1, true),
          historia: x.texto('historia', 30),
          rival: x.texto('rival_mais_forte', 20),
          residuo: x.texto('residuo', 10),
          tratamento: x.opcional('tratamento_residuo'),
          incerteza: x.texto('incerteza', 15)
        }
      }
    })
  type Conjunto = Pick<F5, 'narrativa' | 'relacoes'> & { hipoteses: { id: string; destino: 'mantida' | 'revista' | 'derrubada'; evidencia: string }[] }
  const conjunto = (): Promise<Conjunto> =>
    cx.passos.pedir<Conjunto>({
      ...base,
      chave: 'F5.conjunto',
      porItem: { hipoteses: ['id'] },
      texto: partes(...material([]), [
        tx('O que fazer'),
        tx('Escreva o que liga os temas finais: a narrativa integradora e as relações entre eles. Dê destino a cada hipótese de leitura: hipótese que o corpus contrariou é revista ou derrubada, com a evidência. Os passaportes dos temas são escritos à parte.')
      ]),
      campos: obj({
        narrativa: s(tx('Narrativa integradora: como os temas constroem, juntos, a resposta à pergunta.')),
        relacoes: arr(obj({ par: s(tx('IDs dos dois temas.')), relacao: s(), diferenca: s(tx('Diferença decisiva.')) })),
        hipoteses: arr(obj({ id: s(), destino: um(['mantida', 'revista', 'derrubada']), evidencia: s(tx('Com IDs de excertos.')) }))
      }),
      ler: (v, p) => {
        const l = Leitor.de(v, p)
        const hipoteses = l.lista('hipoteses').map((h) => ({ id: h.id('id'), destino: h.umDe('destino', ['mantida', 'revista', 'derrubada'] as const), evidencia: h.texto('evidencia', 10) }))
        for (const h of reg.hipoteses) if (!hipoteses.some((x) => x.id === h.id)) l.grave(tx`falta o destino de ${h.id}`)
        return {
          narrativa: l.texto('narrativa', 100),
          relacoes: l.lista('relacoes').map((x) => ({ par: x.texto('par'), relacao: x.texto('relacao'), diferenca: x.texto('diferenca') })),
          hipoteses
        }
      }
    })
  const lidos: Passaporte[] = []
  let geral: Conjunto | undefined
  await juntos<unknown>([async () => (geral = await conjunto()), ...finais.map((t, i) => async () => (lidos[i] = await passaporte(t)))])
  const r = { ...geral!, passaportes: lidos }
  for (const h of r.hipoteses) {
    const alvo = reg.hipoteses.find((x) => x.id === h.id)
    if (alvo) Object.assign(alvo, { destino: h.destino, evidencia: h.evidencia })
  }
  for (const x of r.passaportes) {
    const t = reg.tema(x.tema)!
    t.ancoras = [...new Set(x.ancoras.map((a) => a.excerto))]
    t.evidencia_decisiva = x.decisiva
    t.tensoes = [...new Set([...t.tensoes, ...x.tensoes])]
    if (x.busca) t.busca_contraevidencia = x.busca
  }
  const { hipoteses: _h, ...resto } = r
  return { ...resto, adequacao: [] }
}

/** Passports for themes a correction created (division or rebuilding). */
export function temasSemPassaporte(cx: Cx, f5: F5): Tema[] {
  return cx.reg.temasDe('final').filter((t) => !f5.passaportes.some((p) => p.tema === t.id))
}

async function julgar(cx: Cx, chave: string, pares: Par[]): Promise<{ resposta: (typeof RESPOSTAS)[number]; razao: string }[]> {
  const reg = cx.reg
  const itens = pares.map((x, i) => {
    const e = reg.excerto(x.excerto)!
    const d = doc(cx, reg.fontes.find((f) => f.id === e.fonte)!.arquivo)
    const [de, ate] = (/(\d+)(?:-(\d+))?/.exec(e.contexto)?.slice(1).map(Number) ?? [1, 1]) as [number, number]
    return tx`## Item ${i + 1}\nAfirmação: ${x.afirmacao}\nExcerto: “${e.texto.replace(/\n/g, ' / ')}”\nLinhas em volta:\n${numeradas(d, de, ate || de)}`
  })
  return cx.passos.pedir({
    chave,
    quem: 'avaliador',
    funcao: 'adequacao',
    fase: 'F5',
    sistema: await sistema(cx, 'avaliador', [[`${REF}execucao-e-isolamento.md`, 'Avaliador de adequação']]),
    texto: partes(
      [tx('O que fazer'), tx('Para cada item, diga se o excerto, sozinho, sustenta a afirmação, a tensiona ou não se relaciona com ela, com uma frase de razão. O teste é se o excerto carrega a afirmação; as linhas em volta servem só para entender a fala. Afirmação maior do que o excerto mostra não está sustentada.')],
      [tx('Itens'), itens.join('\n\n')]
    ),
    campos: obj({ itens: arr(obj({ item: n(), resposta: um(RESPOSTAS), razao: s() })) }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const lidos = l.lista('itens', 1).map((x) => ({ item: x.numero('item'), resposta: x.umDe('resposta', RESPOSTAS), razao: x.texto('razao', 10) }))
      return pares.map((_, i) => {
        const a = lidos.find((x) => x.item === i + 1)
        if (!a) l.grave(tx`falta o item ${i + 1}`)
        return { resposta: a?.resposta ?? 'não se relaciona', razao: a?.razao ?? '' }
      })
    },
    atividade: { kind: 'guided', step: 'adequacy' }
  })
}

/** Checks each anchor against its claim, has the ones that fail corrected
 *  once and checks those again. An anchor that still does not relate to its
 *  claim is taken out of the theme, unless it is the only one: then the
 *  limitation stays written. */
export async function adequar(cx: Cx, f5: F5): Promise<void> {
  const reg = cx.reg
  const pares: Par[] = f5.passaportes.flatMap((x) => x.ancoras.map((a) => ({ tema: x.tema, excerto: a.excerto, afirmacao: a.afirmacao })))
  const primeira = await julgar(cx, 'F5.adequacao', pares)
  f5.adequacao = pares.map((x, i) => ({ ...x, ...primeira[i]!, acao: primeira[i]!.resposta === 'sustenta' ? 'mantido' : '' }))
  const ruins = f5.adequacao.filter((x) => x.resposta !== 'sustenta')
  if (!ruins.length) return
  const ajustes = await cx.passos.pedir({
    chave: 'F5.ajuste',
    quem: 'principal',
    funcao: 'passaportes',
    fase: 'F5',
    sistema: await sistema(cx, 'principal', [['SKILL.md', 'F5'], [`${REF}execucao-e-isolamento.md`, 'Avaliador de adequação']]),
    texto: partes(
      [tx('O que fazer'), tx('Um avaliador independente leu cada âncora só com a afirmação e apontou os itens abaixo. Para cada um: troque o excerto por outro literal do registro que carregue a afirmação, reescreva a afirmação no tamanho do que o excerto mostra, ou, se ele de fato tensiona o tema, trate-o como tensão e diga como o tema responde a ela.')],
      [tx('Itens'), ruins.map((x, i) => tx`## Item ${i + 1} (${x.tema})\nAfirmação: ${x.afirmacao}\nExcerto: ${excertoTexto(reg, x.excerto)}\nAvaliação: ${tv(x.resposta)}. ${x.razao}`).join('\n\n')],
      [tx('Temas finais'), mapaTexto(reg, reg.temasDe('final'))],
      [tx('Registro de evidências'), registroCabe(cx, 'principal', reg, 60_000)]
    ),
    campos: obj({ itens: arr(obj({ item: n(), acao: um(['trocar excerto', 'reescrever afirmação', 'tratar como tensão']), excerto: s(tx('O ID do excerto novo; vazio se não trocar.')), afirmacao: s(tx('A afirmação que fica, inteira.')), faz: s(tx('O que o excerto faz no argumento, ou como o tema responde à tensão.')) })) }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const lidos = l.lista('itens', 1).map((x) => {
        const acao = x.umDe('acao', ['trocar excerto', 'reescrever afirmação', 'tratar como tensão'] as const)
        const excerto = reg.excertoEm(x.opcional('excerto'))
        if (acao === 'trocar excerto' && !reg.literal(excerto)) x.grave(tx`${excerto || tv('(vazio)')} não é um excerto literal do registro`)
        return { item: x.numero('item'), acao, excerto, afirmacao: acao === 'tratar como tensão' ? x.opcional('afirmacao') : x.texto('afirmacao', 20), faz: x.texto('faz', 10) }
      })
      ruins.forEach((_, i) => {
        if (!lidos.some((x) => x.item === i + 1)) l.grave(tx`falta o item ${i + 1}`)
      })
      return ruins.map((_, i) => lidos.find((x) => x.item === i + 1)!)
    },
    atividade: { kind: 'guided', step: 'adjust' }
  })
  const denovo: { alvo: F5['adequacao'][number]; par: Par }[] = []
  ruins.forEach((x, i) => {
    const a = ajustes[i]!
    const passaporte = f5.passaportes.find((p) => p.tema === x.tema)!
    const ancora = passaporte.ancoras.find((y) => y.excerto === x.excerto && y.afirmacao === x.afirmacao)!
    const tema = reg.tema(x.tema)!
    if (a.acao === 'tratar como tensão') {
      if (passaporte.ancoras.length > 1) passaporte.ancoras = passaporte.ancoras.filter((y) => y !== ancora)
      passaporte.tensoes = [...new Set([...passaporte.tensoes, x.excerto])]
      tema.tensoes = [...new Set([...tema.tensoes, x.excerto])]
      x.acao = tx`tratado como tensão: ${a.faz}`
    } else {
      const novo = a.acao === 'trocar excerto' ? a.excerto : x.excerto
      Object.assign(ancora, { excerto: novo, afirmacao: a.afirmacao, faz: a.faz })
      x.acao = a.acao === 'trocar excerto' ? tx`trocado por ${novo}` : tx('afirmação reescrita')
      denovo.push({ alvo: x, par: { tema: x.tema, excerto: novo, afirmacao: a.afirmacao } })
    }
  })
  if (denovo.length) {
    const segunda = await julgar(cx, 'F5.adequacao.reconferencia', denovo.map((x) => x.par))
    denovo.forEach(({ par }, i) => {
      const r = segunda[i]!
      const passaporte = f5.passaportes.find((p) => p.tema === par.tema)!
      let acao = tx('mantido depois da correção')
      if (r.resposta !== 'sustenta') {
        const outras = passaporte.ancoras.filter((y) => !(y.excerto === par.excerto && y.afirmacao === par.afirmacao))
        if (outras.length) {
          passaporte.ancoras = outras
          acao = tx('retirado das âncoras')
        } else acao = tx('mantido por ser a única âncora do tema; limitação declarada')
      }
      f5.adequacao.push({ ...par, ...r, acao })
    })
  }
  for (const p of f5.passaportes) reg.tema(p.tema)!.ancoras = [...new Set(p.ancoras.map((a) => a.excerto))]
}

/** After a correction: passports follow the anchors the record has now. */
export function alinharPassaportes(cx: Cx, f5: F5): void {
  const reg = cx.reg
  f5.passaportes = f5.passaportes.filter((p) => reg.tema(p.tema))
  for (const t of reg.temasDe('final')) {
    const p = f5.passaportes.find((x) => x.tema === t.id)
    const irmao = f5.passaportes.find((x) => reg.tema(x.tema)?.origem?.some((o) => t.origem?.includes(o)))
    if (!t.ancoras?.length) {
      // A theme born of a correction has no anchors yet: its own codes' first
      // literal excerpts, from different sources when there are.
      const lit = t.codigos.flatMap((c) => reg.codigo(c)?.excertos ?? []).filter((q) => reg.literal(q))
      const porFonte = [...new Map(lit.map((q) => [reg.excerto(q)!.fonte, q])).values()]
      t.ancoras = [...new Set([...porFonte, ...lit])].slice(0, 2)
    }
    if (!p) {
      f5.passaportes.push({
        tema: t.id,
        ancoras: t.ancoras.map((q) => ({ excerto: q, afirmacao: t.afirmacao, faz: tx('escolhido pelo programa entre os excertos do tema, depois da correção; sem checagem de adequação própria') })),
        decisiva: t.evidencia_decisiva ?? [],
        tensoes: t.tensoes,
        busca: t.busca_contraevidencia ?? '',
        historia: tx('Tema criado na correção do portão.'),
        rival: irmao?.rival ?? tx('A mesma da versão anterior do tema.'),
        residuo: irmao?.residuo ?? tx('Não descrito.'),
        tratamento: '',
        incerteza: irmao?.incerteza ?? tx('O tema nasceu na correção e não passou por nova contestação.')
      })
      continue
    }
    p.ancoras = t.ancoras.map((q) => p.ancoras.find((a) => a.excerto === q) ?? { excerto: q, afirmacao: t.afirmacao, faz: tx('incluído na correção do portão') })
    p.decisiva = t.evidencia_decisiva ?? []
    p.tensoes = t.tensoes
  }
}

export function f5Texto(cx: Cx, f5: F5, f4: F4, narrativa: string, alertas: { codigo: string; mensagem: string; ref: string }[], matriz: string): string {
  const reg = cx.reg
  const finais = reg.temasDe('final')
  return [
    tx('# F5 — Temas finais e passaportes'),
    '',
    tx('## Arquitetura final'),
    '',
    temasTabela(finais),
    '',
    tx('## Narrativa integradora'),
    '',
    narrativa,
    '',
    tx('## Passaportes'),
    '',
    ...f5.passaportes.flatMap((p) => {
      const t = reg.tema(p.tema)!
      const d = f4.d.decisoes.filter((x) => t.origem?.includes(x.tema))
      return [
        `### ${t.id} — ${t.nome}`,
        '',
        tx`**Conceito organizador central:** ${t.conceito}`,
        '',
        tx`**Afirmação interpretativa:** este tema argumenta que ${t.afirmacao}`,
        '',
        tx`**Fronteira:** ${t.fronteira}`,
        '',
        tx`**Variação e tensão:** ${t.variacao}`,
        '',
        tx`**Genealogia:** ${t.origem?.length ? tx`vem de ${t.origem.join(', ')}` : tx('nasceu na contestação')}; detalhes em \`genealogia.md\`. ${p.historia}`,
        '',
        tx('**Excertos-âncora:**'),
        '',
        tabela(
          ['ID', tx('Excerto literal'), tx('Fonte e localização'), tx('Afirmação que sustenta'), tx('O que faz no argumento')],
          p.ancoras.map((a) => {
            const e = reg.excerto(a.excerto)!
            return [e.id, `“${e.texto}”`, `${reg.fontes.find((f) => f.id === e.fonte)?.arquivo}, ${lugar(e.localizador)}`, a.afirmacao, a.faz]
          })
        ),
        '',
        tx`**Excertos que tensionam o tema:** ${t.tensoes.length ? t.tensoes.map((q) => excertoTexto(reg, q)).join('; ') : tx('nenhum encontrado')}.`,
        '',
        tx`**Busca de contraevidência:** ${t.busca_contraevidencia || tx('não registrada')}`,
        '',
        cx.passos.isolamento === 'nenhum' ? tx`**Rival interpretativa mais forte:** ${p.rival}` : tx`**Rival interpretativa mais forte (independente):** ${p.rival}`,
        '',
        tx`**Evidência decisiva da escolha:** ${p.decisiva.join(', ') || tx('não indicada')}`,
        '',
        tx`**Resíduo:** ${p.residuo} ${p.tratamento}`,
        '',
        tx`**Decisão:** ${d.map((x) => `${x.tema}: ${tv(x.decisao)}`).join('; ') || tx('tema novo')}`,
        '',
        tx`**Zona de incerteza:** ${p.incerteza}`,
        '',
        tx('**Participação humana:** nenhuma nesta rodada.'),
        ''
      ]
    }),
    tx('## Checagem de adequação'),
    '',
    tx('Feita por avaliador que recebeu só excerto, contexto e afirmação.'),
    '',
    tabela([tx('Excerto'), tx('Afirmação'), tx('Resposta'), tx('Razão'), tx('Ação')], f5.adequacao.map((x) => [x.excerto, x.afirmacao, x.resposta, x.razao, x.acao])),
    '',
    tx('## Relações e fronteiras'),
    '',
    tabela([tx('Par de temas'), tx('Relação'), tx('Diferença decisiva')], f5.relacoes.map((x) => [x.par, x.relacao, x.diferenca])),
    '',
    tx('## Distribuição da evidência'),
    '',
    matriz,
    '',
    tabela([tx('Alerta do auditor'), tx('O que diz'), tx('Onde')], alertas.map((a) => [a.codigo, a.mensagem, a.ref])),
    '',
    tx('## Destino das hipóteses de F1'),
    '',
    tabela(['ID', tx('Hipótese'), tx('Destino'), tx('Evidência')], reg.hipoteses.map((h) => [h.id, h.texto, h.destino, h.evidencia])),
    ''
  ].join('\n')
}
