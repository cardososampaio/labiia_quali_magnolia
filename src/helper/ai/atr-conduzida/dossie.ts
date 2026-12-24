/**
 * The audit dossier and the final status, made by the program from what
 * happened in the analysis. "Completa" appears only with every gate passed,
 * the whole corpus read and the record without errors: a failed gate, or one
 * not evaluated, never becomes approval in the text.
 */
import { tv, tx } from '../idioma'
import { lerJson, tabela, type Cx } from './contexto'
import type { F4 } from './contestacao'
import type { F5 } from './finais'
import type { F0 } from './f0f1'
import type { Fechamento, Item } from './relato'
import type { Integridade } from './registro-arquivos'
import { notasTexto } from './portao'
import type { Rival } from './temas'

export interface Estatuto {
  completa: boolean
  frase: string
  cobertura: string
  linhas: [string, string][]
}

export function efeitoDe(integ: Integridade): string {
  const d = integ.bruto.diff_temas as Record<string, unknown> | undefined
  return typeof d?.efeito === 'string' ? d.efeito : ''
}

/** How far each part of the analysis was kept from the others. */
function perfilTexto(cx: Cx): string {
  switch (cx.passos.isolamento) {
    case 'passos':
      return tx('isolado: cada passo em conversa própria, aberta pelo programa')
    case 'papeis':
      return tx`isolado por papel: em ${cx.passos.aplicativo}, o analista principal, o rival e os avaliadores trabalharam em conversas diferentes`
    case 'nenhum':
      return tx`não isolado: em ${cx.passos.aplicativo}, uma mesma conversa fez papéis diferentes`
  }
}

export async function calcularEstatuto(cx: Cx, integ: Integridade): Promise<Estatuto> {
  const falhas = cx.pareceres.filter((p) => p.resultado === 'FAIL').map((p) => p.fase)
  const computadas = Object.entries(cx.computados).filter(([, c]) => !c.ok).map(([f]) => f)
  const cobertura = String((integ.bruto.cobertura as Record<string, unknown> | undefined)?.estado ?? 'indeterminada')
  const apt = String((await lerJson(cx, 'aptidao.json'))?.resultado ?? 'N/A')
  const junto = cx.passos.isolamento === 'nenhum'
  const efeito = tv(efeitoDe(integ)) || tx('efeito não calculado')
  const sem = integ.erros.length === 0
  const avaliadas = new Set(cx.pareceres.map((p) => p.fase))
  const faltam = ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6'].filter((f) => !avaliadas.has(f))
  const completa = !falhas.length && !computadas.length && !faltam.length && cobertura === 'integral' && sem
  const portoes = [
    falhas.length ? tx`portões interpretativos não aprovados: ${falhas.join(', ')}` : faltam.length ? '' : tx('todos os portões interpretativos aprovados'),
    computadas.length ? tx`conferências do registro com erro: ${computadas.join(', ')}` : ''
  ].filter(Boolean)
  const frase = completa
    ? tx('ATR autônoma completa no escopo declarado e auditável; redação pronta para incorporação em manuscrito; sem validação humana.')
    : tx`ATR autônoma em nível de exploração: ${[...portoes, cobertura === 'integral' ? '' : tx`cobertura ${tv(cobertura)}`].filter(Boolean).join('; ') || tx('avaliação final pendente')}. Sem validação humana.`
  return {
    completa,
    cobertura,
    frase: junto ? tx`${frase} Contestação sem independência garantida, ${efeito}.` : tx`${frase} Contestação independente, ${efeito}.`,
    linhas: [
      [tx('Fluxo'), tx('F0–F6 executado')],
      [tx('Perfil de execução'), perfilTexto(cx)],
      [tx('Aptidão'), tv(apt)],
      [tx('Cobertura'), tv(cobertura)],
      [tx('Evidências'), sem ? tx('verificáveis') : tv('limitadas')],
      [tx('Contestação e seu efeito'), junto ? tx`independência não garantida; ${efeito}` : tx`independente; ${efeito}`],
      [tx('Avaliação dos portões'), junto ? tx('independência não garantida: a mesma conversa produziu e avaliou') : tx('independente, em contexto limpo')],
      [tx('Privacidade'), cx.anonimizado ? tx('padrão aplicado e pendente de confirmação') : tx('decidida pelo usuário')],
      [tx('Participação humana'), tx('pergunta, contexto e escolha do corpus')],
      [tx('Validação humana'), tv('ausente')],
      [tx('Prontidão'), completa ? tv('manuscrito') : tx('exploração')]
    ]
  }
}

const recebeu = (): [funcao: string, recebeu: string, oculto: string, artefato: string][] => [
  [tx('analista rival'), tx('corpus, pergunta, constituição e lente atribuída'), tx('memo reflexivo, memos, códigos, hipóteses e temas do analista principal'), '`rival/03-temas-candidatos.md`, `rival/evidencias.jsonl`'],
  [tx('segunda leitura de bloco sem material'), tx('o bloco, as linhas vizinhas, a pergunta e a constituição'), tx('a decisão e a razão da primeira leitura'), tx('decisão do bloco em `saida/02-codificacao-reflexiva.md`')],
  [tx('contestador'), tx('primeiro, só nome, conceito e afirmação dos temas; depois, registro e corpus'), tx('a aposta, as fronteiras e as razões do analista principal'), '`saida/04-contestacao-e-revisao.md`'],
  [tx('releitura do corpus'), tx('cada bloco, o mapa revisado e os excertos do bloco'), tx('as razões das decisões'), '`saida/04-contestacao-e-revisao.md`'],
  [tx('avaliador de adequação'), tx('excerto, linhas em volta e afirmação'), tx('nome do tema e o restante do argumento'), '`saida/05-temas-finais-e-passaportes.md`'],
  [tx('avaliador de portões'), tx('arquivos da fase, registro e rubrica'), tx('a conversa que produziu os arquivos'), '`saida/portao-FN.md`']
]

export function dossieTexto(cx: Cx, x: { est: Estatuto; f0: F0; f4: F4; f5: F5; rival: Rival; fecho: Fechamento; sobre: Item[]; integ: Integridade; privacidade: Record<string, unknown> | null; inicio: string; fim: string }): string {
  const { principal, avaliador } = cx.passos.ctx
  const reg = cx.reg
  const feitos = Object.entries(cx.passos.feitos)
  const chamadas = cx.passos.ctx.estado.calls
  const tentadas = feitos.filter(([, p]) => p.tentativas > 1).length
  const ressalvas = feitos.filter(([, p]) => p.ressalvas?.length)
  const literais = reg.excertos.filter((e) => e.forma === 'literal').length
  const candidatos = Array.isArray(x.privacidade?.candidatos) ? (x.privacidade.candidatos as Record<string, unknown>[]) : []
  const semMaterial = cx.estadosBloco.filter((b) => b.fase === 'F2' && b.conversa === 'principal' && b.decisao === 'sem_material').map((b) => b.bloco)
  const principalNome = cx.passos.nomeDoModelo(principal)
  const avaliadorNome = cx.passos.nomeDoModelo(avaliador)
  return [
    tx('# F6 — Dossiê de auditoria'),
    '',
    tx('Montado pelo programa a partir do que aconteceu na análise. O modelo escreveu as respostas aos alertas, as decisões e o que ficou em aberto.'),
    '',
    tx('## A. Estatuto da entrega'),
    '',
    `> ${x.est.frase}`,
    '',
    tabela([tx('Dimensão'), tx('Registro')], x.est.linhas),
    '',
    tx('## B. Manifesto de IA'),
    '',
    tabela(
      [tx('Campo'), tx('Registro')],
      [
        [tx('Início e fim'), tx`${x.inicio} a ${x.fim}`],
        [tx('Ambiente'), tx('labiia_quali, fluxo conduzido pelo programa')],
        [tx('Analista principal'), principalNome],
        [tx('Rival e avaliadores'), avaliadorNome],
        [tx('Método'), tx('skill analise-tematica-reflexiva')],
        [tx('Rota, profundidade e perfil'), tx`autônoma; ${cx.pedido.depth === 'aprofundada' ? tx('Aprofundada') : tx('Essencial')}`],
        [tx('Perfil de execução'), perfilTexto(cx)],
        [tx('Corpus processado'), tx`${cx.docs.length} documento(s), ${cx.blocos.length} bloco(s)${cx.pedido.source === 'codes' ? tx(', só com os trechos dos códigos escolhidos') : ''}`],
        [tx('Chamadas ao modelo'), tx`${chamadas}, uma linha por chamada em chamadas.jsonl; ${tentadas} passo(s) precisaram de nova tentativa`]
      ]
    ),
    '',
    tx('### Limitações desta execução'),
    '',
    [
      tx('O corpus foi analisado como um conjunto: diferenças entre casos (cidades, grupos) não foram isoladas em análises próprias.'),
      ...(cx.passos.isolamento === 'nenhum' ? [tx('Uma mesma conversa do aplicativo de IA fez o papel do analista principal, do rival ou de avaliador. A contestação e os portões podem repetir o raciocínio que deveriam testar: não os apresente como avaliação independente.')] : []),
      ...cx.avisos,
      ...ressalvas.map(([k, p]) => tx`Passo ${k}: ${p.ressalvas!.length} ponto(s) da resposta seguiram com ressalva, como excertos não encontrados palavra por palavra, guardados como paráfrase.`)
    ]
      .map((t) => `- ${t}`)
      .join('\n'),
    '',
    tx('## C. Funções e isolamento'),
    '',
    tabela([tx('Função'), tx('Modelo'), tx('O que recebeu'), tx('O que foi ocultado'), tx('Artefato')], recebeu().map(([f, r, o, a]) => [f, avaliadorNome, r, o, a])),
    '',
    tx('## D. Matriz de delegação'),
    '',
    tabela(
      [tx('Fase'), tx('Função delegada'), tx('Modelo'), tx('Verificação'), tx('Papel humano')],
      ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6'].map((f) => [f, tx('interpretação e redação'), f === 'F4' ? tx`${principalNome}; contestação por ${avaliadorNome}` : principalNome, tx`portão independente: ${cx.pareceres.find((p) => p.fase === f)?.resultado ?? tx('não aberto')}`, f === 'F0' ? tx('pergunta, contexto e corpus') : 'nenhum'])
    ),
    '',
    tx('## E. Passos executados'),
    '',
    tabela([tx('Passo'), tx('Concluído em'), tx('Duração (s)'), tx('Tentativas')], feitos.map(([k, p]) => [p.adiantado ? `${k} *` : k, p.em, Math.round(p.ms / 1000), p.tentativas])),
    '',
    tx('\\* Pedido enquanto o portão anterior avaliava. A resposta só foi usada porque o portão não mudou nada do que esse passo recebeu; quando muda, o passo é refeito.'),
    '',
    tx('## F. Participação humana'),
    '',
    tx('O pesquisador escolheu a pergunta, o contexto, o corpus, a profundidade e os modelos. Nenhuma intervenção humana durante as fases.'),
    '',
    tx('## G. Cobertura'),
    '',
    tx`Resultado do auditor: ${tv(x.est.cobertura)}. Cada bloco foi enviado ao modelo e devolveu memo em F1, decisão em F2 e releitura em F4. Blocos sem material para a pergunta, confirmados por segunda leitura: ${semMaterial.join(', ') || tv('nenhum')}. O mapa por bloco está em \`programa/cobertura.md\`.`,
    '',
    tabela([tx('Fonte'), tx('Estatuto'), tx('Observação')], x.f0.fontes.map((f) => [f.arquivo, f.estatuto, f.observacao])),
    '',
    tx('## H. Verificação de citações'),
    '',
    tx`Excertos literais no registro, todos conferidos palavra por palavra no corpus: ${literais}. Paráfrases, que não sustentam tema nem são citadas: ${reg.excertos.length - literais}. No registro do rival: ${x.rival.exatos} de ${x.rival.literais} literais conferidos. As citações do relatório foram inseridas pelo programa a partir do registro.`,
    '',
    tx('## I. Checagem de adequação'),
    '',
    tabela([tx('Excerto'), tx('Afirmação'), tx('Resposta'), tx('Ação')], x.f5.adequacao.map((a) => [a.excerto, a.afirmacao, a.resposta, a.acao])),
    '',
    tx('## J. Portões'),
    '',
    tabela(
      [tx('Fase'), tx('Conferência do programa'), tx('Parecer interpretativo'), tx('Critérios insuficientes'), tx('Critérios frágeis'), tx('Arquivo')],
      cx.pareceres.map((p) => [
        p.fase,
        cx.computados[p.fase] ? `${cx.computados[p.fase]!.ok ? 'PASS' : 'FAIL'}: ${cx.computados[p.fase]!.texto}` : 'N/A',
        `${p.resultado}${p.naoFeito ? tx(' (avaliação não feita)') : p.reavaliado ? tx(' depois de correção e reavaliação') : ''}`,
        notasTexto(p.insuficientes),
        notasTexto(p.frageis),
        p.arquivo
      ])
    ),
    '',
    tabela([tx('Fase'), tx('Ponto mais fraco'), tx('Problema mais grave'), tx('Afirmação mais exposta'), tx('Correção')], cx.pareceres.map((p) => [p.fase, p.temaFraco, p.problemaGrave, p.afirmacaoExposta, p.corrigido ?? 'nenhuma'])),
    '',
    tx('## K. Alertas do auditor e respostas'),
    '',
    tabela([tx('Alerta'), tx('Resposta'), tx('Mudança')], x.fecho.alertas.map((a) => [a.item, a.resposta, a.mudanca])),
    '',
    tx`Na auditoria final: ${x.integ.erros.length} erro(s) e ${x.integ.alertas.length} alerta(s), em \`auditoria-integridade.json\`.`,
    ...(x.integ.erros.length ? ['', tabela([tx('Erro que restou'), tx('O que diz'), tx('Onde')], x.integ.erros.map((e) => [e.codigo, e.mensagem, e.ref]))] : []),
    '',
    tx('## L. Sobrealegação'),
    '',
    tabela([tx('Onde'), tx('Termo'), tx('Resposta'), tx('Razão')], x.sobre.map((i, k) => [i.onde, i.termo, x.fecho.sobre[k]?.resposta, x.fecho.sobre[k]?.razao])),
    '',
    tx('## M. Privacidade'),
    '',
    tx`${cx.anonimizado ? tx('O programa anonimizou o corpus antes da leitura; a decisão espera confirmação do pesquisador.') : tx('O pesquisador declarou que os nomes já são pseudônimos ou que tem autorização para mantê-los.')} O auditor listou ${candidatos.length} possível(is) identificador(es) nos textos de saída, em \`privacidade.json\`; confira antes de divulgar.`,
    '',
    tx('## N. Contestação'),
    '',
    tabela(
      [tx('Tema'), tx('Condição de derrota, escrita pelo contestador'), tx('Contraevidência'), tx('Resultado'), tx('Decisão')],
      x.f4.ct.temas.map((t) => [t.tema, x.f4.conds.find((c) => c.tema === t.tema)?.queda, t.contra.join(', ') || t.busca, t.resultado, x.f4.d.decisoes.find((d) => d.tema === t.tema)?.decisao])
    ),
    '',
    tx('A trilha do que o rival recebeu e de quando seu mapa foi liberado está em `programa/trilha-independencia.md`.'),
    '',
    tx('## O. Hipóteses e contaminação'),
    '',
    tabela([tx('Hipótese'), tx('Destino'), tx('Evidência')], reg.hipoteses.map((h) => [`${h.id}: ${h.texto}`, h.destino, h.evidencia])),
    '',
    tabela([tx('O que chegou antes do corpus'), tx('Risco'), tx('O que foi feito')], x.f0.contaminacao.map((c) => [c.item, c.risco, c.tratamento])),
    '',
    tx('## P. Passaportes dos temas'),
    '',
    tx('Em `saida/05-temas-finais-e-passaportes.md`.'),
    '',
    tx('## Q. O que fica em aberto'),
    '',
    x.fecho.aberto,
    '',
    tx('## R. Pacote de saída'),
    '',
    tabela([tx('Arquivo'), tx('Presente?')], ['evidencias.jsonl', 'genealogia.md', 'citacoes.jsonl', 'verificacao-citacoes.jsonl', 'manifesto-corpus.jsonl', 'leitura.jsonl', 'auditoria-integridade.json', 'privacidade.json', 'sobrealegacao.json', 'aptidao.json', 'rival/evidencias.jsonl', 'rival/03-temas-candidatos.md'].map((f) => [f, cx.escritos.has(f) ? tv('sim') : 'N/A'])),
    ''
  ].join('\n')
}
