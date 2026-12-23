/**
 * The audit dossier and the final status, made by the program from what
 * happened in the analysis. "Completa" appears only with every gate passed,
 * the whole corpus read and the record without errors: a failed gate, or one
 * not evaluated, never becomes approval in the text.
 */
import { lerJson, tabela, type Cx } from './contexto'
import type { F4 } from './contestacao'
import type { F5 } from './finais'
import type { F0 } from './f0f1'
import type { Fechamento, Item } from './relato'
import type { Integridade } from './registro-arquivos'
import type { Rival } from './temas'

export interface Estatuto {
  completa: boolean
  frase: string
  linhas: [string, string][]
}

export function efeitoDe(integ: Integridade): string {
  const d = integ.bruto.diff_temas as Record<string, unknown> | undefined
  return typeof d?.efeito === 'string' ? d.efeito : ''
}

export async function calcularEstatuto(cx: Cx, integ: Integridade): Promise<Estatuto> {
  const falhas = cx.pareceres.filter((p) => p.resultado === 'FAIL').map((p) => p.fase)
  const computadas = Object.entries(cx.computados).filter(([, c]) => !c.ok).map(([f]) => f)
  const cobertura = String((integ.bruto.cobertura as Record<string, unknown> | undefined)?.estado ?? 'indeterminada')
  const apt = String((await lerJson(cx, 'aptidao.json'))?.resultado ?? 'N/A')
  const efeito = efeitoDe(integ) || 'efeito não calculado'
  const sem = integ.erros.length === 0
  const avaliadas = new Set(cx.pareceres.map((p) => p.fase))
  const faltam = ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6'].filter((f) => !avaliadas.has(f))
  const completa = !falhas.length && !computadas.length && !faltam.length && cobertura === 'integral' && sem
  const portoes = [
    falhas.length ? `portões interpretativos não aprovados: ${falhas.join(', ')}` : faltam.length ? '' : 'todos os portões interpretativos aprovados',
    computadas.length ? `conferências do registro com erro: ${computadas.join(', ')}` : ''
  ].filter(Boolean)
  const frase = completa
    ? 'ATR autônoma completa no escopo declarado e auditável; redação pronta para incorporação em manuscrito; sem validação humana.'
    : `ATR autônoma em nível de exploração: ${[...portoes, cobertura === 'integral' ? '' : `cobertura ${cobertura}`].filter(Boolean).join('; ') || 'avaliação final pendente'}. Sem validação humana.`
  return {
    completa,
    frase: `${frase} Contestação independente, ${efeito}.`,
    linhas: [
      ['Fluxo', 'F0–F6 executado'],
      ['Perfil de execução', 'isolado: cada passo em conversa própria, aberta pelo programa'],
      ['Aptidão', apt],
      ['Cobertura', cobertura],
      ['Evidências', sem ? 'verificáveis' : 'limitadas'],
      ['Contestação e seu efeito', `independente; ${efeito}`],
      ['Avaliação dos portões', 'independente, em contexto limpo'],
      ['Privacidade', cx.anonimizado ? 'padrão aplicado e pendente de confirmação' : 'decidida pelo usuário'],
      ['Participação humana', 'pergunta, contexto e escolha do corpus'],
      ['Validação humana', 'ausente'],
      ['Prontidão', completa ? 'manuscrito' : 'exploração']
    ]
  }
}

const RECEBEU: [funcao: string, recebeu: string, oculto: string, artefato: string][] = [
  ['analista rival', 'corpus, pergunta, constituição e lente atribuída', 'memo reflexivo, memos, códigos, hipóteses e temas do analista principal', '`rival/03-temas-candidatos.md`, `rival/evidencias.jsonl`'],
  ['segunda leitura de bloco sem material', 'o bloco, as linhas vizinhas, a pergunta e a constituição', 'a decisão e a razão da primeira leitura', 'decisão do bloco em `saida/02-codificacao-reflexiva.md`'],
  ['contestador', 'primeiro, só nome, conceito e afirmação dos temas; depois, registro e corpus', 'a aposta, as fronteiras e as razões do analista principal', '`saida/04-contestacao-e-revisao.md`'],
  ['releitura do corpus', 'cada bloco, o mapa revisado e os excertos do bloco', 'as razões das decisões', '`saida/04-contestacao-e-revisao.md`'],
  ['avaliador de adequação', 'excerto, linhas em volta e afirmação', 'nome do tema e o restante do argumento', '`saida/05-temas-finais-e-passaportes.md`'],
  ['avaliador de portões', 'arquivos da fase, registro e rubrica', 'a conversa que produziu os arquivos', '`saida/portao-FN.md`']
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
  const principalNome = `${principal.model}, esforço ${principal.effort}`
  const avaliadorNome = `${avaliador.model}, esforço ${avaliador.effort}`
  return [
    '# F6 — Dossiê de auditoria',
    '',
    'Montado pelo programa a partir do que aconteceu na análise. O modelo escreveu as respostas aos alertas, as decisões e o que ficou em aberto.',
    '',
    '## A. Estatuto da entrega',
    '',
    `> ${x.est.frase}`,
    '',
    tabela(['Dimensão', 'Registro'], x.est.linhas),
    '',
    '## B. Manifesto de IA',
    '',
    tabela(
      ['Campo', 'Registro'],
      [
        ['Início e fim', `${x.inicio} a ${x.fim}`],
        ['Ambiente', 'labiia_quali, fluxo conduzido pelo programa'],
        ['Analista principal', principalNome],
        ['Rival e avaliadores', avaliadorNome],
        ['Método', 'skill analise-tematica-reflexiva'],
        ['Rota, profundidade e perfil', `autônoma; ${cx.pedido.depth === 'aprofundada' ? 'Aprofundada' : 'Essencial'}; isolado`],
        ['Corpus processado', `${cx.docs.length} documento(s), ${cx.blocos.length} bloco(s)${cx.pedido.source === 'codes' ? ', só com os trechos dos códigos escolhidos' : ''}`],
        ['Chamadas ao modelo', `${chamadas}, uma linha por chamada em chamadas.jsonl; ${tentadas} passo(s) precisaram de nova tentativa`]
      ]
    ),
    '',
    '### Limitações desta execução',
    '',
    [
      'O corpus foi analisado como um conjunto: diferenças entre casos (cidades, grupos) não foram isoladas em análises próprias.',
      ...cx.avisos,
      ...ressalvas.map(([k, p]) => `Passo ${k}: ${p.ressalvas!.length} ponto(s) da resposta seguiram com ressalva, como excertos não encontrados palavra por palavra, guardados como paráfrase.`)
    ]
      .map((t) => `- ${t}`)
      .join('\n'),
    '',
    '## C. Funções e isolamento',
    '',
    tabela(['Função', 'Modelo', 'O que recebeu', 'O que foi ocultado', 'Artefato'], RECEBEU.map(([f, r, o, a]) => [f, avaliadorNome, r, o, a])),
    '',
    '## D. Matriz de delegação',
    '',
    tabela(
      ['Fase', 'Função delegada', 'Modelo', 'Verificação', 'Papel humano'],
      ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6'].map((f) => [f, 'interpretação e redação', f === 'F4' ? `${principalNome}; contestação por ${avaliadorNome}` : principalNome, `portão independente: ${cx.pareceres.find((p) => p.fase === f)?.resultado ?? 'não aberto'}`, f === 'F0' ? 'pergunta, contexto e corpus' : 'nenhum'])
    ),
    '',
    '## E. Passos executados',
    '',
    tabela(['Passo', 'Concluído em', 'Duração (s)', 'Tentativas'], feitos.map(([k, p]) => [p.adiantado ? `${k} *` : k, p.em, Math.round(p.ms / 1000), p.tentativas])),
    '',
    '\\* Pedido enquanto o portão anterior avaliava. A resposta só foi usada porque o portão não mudou nada do que esse passo recebeu; quando muda, o passo é refeito.',
    '',
    '## F. Participação humana',
    '',
    'O pesquisador escolheu a pergunta, o contexto, o corpus, a profundidade e os modelos. Nenhuma intervenção humana durante as fases.',
    '',
    '## G. Cobertura',
    '',
    `Resultado do auditor: ${x.est.linhas.find(([k]) => k === 'Cobertura')![1]}. Cada bloco foi enviado ao modelo e devolveu memo em F1, decisão em F2 e releitura em F4. Blocos sem material para a pergunta, confirmados por segunda leitura: ${semMaterial.join(', ') || 'nenhum'}. O mapa por bloco está em \`programa/cobertura.md\`.`,
    '',
    tabela(['Fonte', 'Estatuto', 'Observação'], x.f0.fontes.map((f) => [f.arquivo, f.estatuto, f.observacao])),
    '',
    '## H. Verificação de citações',
    '',
    `Excertos literais no registro, todos conferidos palavra por palavra no corpus: ${literais}. Paráfrases, que não sustentam tema nem são citadas: ${reg.excertos.length - literais}. No registro do rival: ${x.rival.exatos} de ${x.rival.literais} literais conferidos. As citações do relatório foram inseridas pelo programa a partir do registro.`,
    '',
    '## I. Checagem de adequação',
    '',
    tabela(['Excerto', 'Afirmação', 'Resposta', 'Ação'], x.f5.adequacao.map((a) => [a.excerto, a.afirmacao, a.resposta, a.acao])),
    '',
    '## J. Portões',
    '',
    tabela(
      ['Fase', 'Conferência do programa', 'Parecer interpretativo', 'Critérios insuficientes', 'Critérios frágeis', 'Arquivo'],
      cx.pareceres.map((p) => [
        p.fase,
        cx.computados[p.fase] ? `${cx.computados[p.fase]!.ok ? 'PASS' : 'FAIL'}: ${cx.computados[p.fase]!.texto}` : 'N/A',
        `${p.resultado}${p.naoFeito ? ' (avaliação não feita)' : p.reavaliado ? ' depois de correção e reavaliação' : ''}`,
        p.insuficientes.join('; '),
        p.frageis.join('; '),
        p.arquivo
      ])
    ),
    '',
    tabela(['Fase', 'Ponto mais fraco', 'Problema mais grave', 'Afirmação mais exposta', 'Correção'], cx.pareceres.map((p) => [p.fase, p.temaFraco, p.problemaGrave, p.afirmacaoExposta, p.corrigido ?? 'nenhuma'])),
    '',
    '## K. Alertas do auditor e respostas',
    '',
    tabela(['Alerta', 'Resposta', 'Mudança'], x.fecho.alertas.map((a) => [a.item, a.resposta, a.mudanca])),
    '',
    `Na auditoria final: ${x.integ.erros.length} erro(s) e ${x.integ.alertas.length} alerta(s), em \`auditoria-integridade.json\`.`,
    ...(x.integ.erros.length ? ['', tabela(['Erro que restou', 'O que diz', 'Onde'], x.integ.erros.map((e) => [e.codigo, e.mensagem, e.ref]))] : []),
    '',
    '## L. Sobrealegação',
    '',
    tabela(['Onde', 'Termo', 'Resposta', 'Razão'], x.sobre.map((i, k) => [i.onde, i.termo, x.fecho.sobre[k]?.resposta, x.fecho.sobre[k]?.razao])),
    '',
    '## M. Privacidade',
    '',
    `${cx.anonimizado ? 'O programa anonimizou o corpus antes da leitura; a decisão espera confirmação do pesquisador.' : 'O pesquisador declarou que os nomes já são pseudônimos ou que tem autorização para mantê-los.'} O auditor listou ${candidatos.length} possível(is) identificador(es) nos textos de saída, em \`privacidade.json\`; confira antes de divulgar.`,
    '',
    '## N. Contestação',
    '',
    tabela(
      ['Tema', 'Condição de derrota, escrita pelo contestador', 'Contraevidência', 'Resultado', 'Decisão'],
      x.f4.ct.temas.map((t) => [t.tema, x.f4.conds.find((c) => c.tema === t.tema)?.queda, t.contra.join(', ') || t.busca, t.resultado, x.f4.d.decisoes.find((d) => d.tema === t.tema)?.decisao])
    ),
    '',
    'A trilha do que o rival recebeu e de quando seu mapa foi liberado está em `programa/trilha-independencia.md`.',
    '',
    '## O. Hipóteses e contaminação',
    '',
    tabela(['Hipótese', 'Destino', 'Evidência'], reg.hipoteses.map((h) => [`${h.id}: ${h.texto}`, h.destino, h.evidencia])),
    '',
    tabela(['O que chegou antes do corpus', 'Risco', 'O que foi feito'], x.f0.contaminacao.map((c) => [c.item, c.risco, c.tratamento])),
    '',
    '## P. Passaportes dos temas',
    '',
    'Em `saida/05-temas-finais-e-passaportes.md`.',
    '',
    '## Q. O que fica em aberto',
    '',
    x.fecho.aberto,
    '',
    '## R. Pacote de saída',
    '',
    tabela(['Arquivo', 'Presente?'], ['evidencias.jsonl', 'genealogia.md', 'citacoes.jsonl', 'verificacao-citacoes.jsonl', 'manifesto-corpus.jsonl', 'leitura.jsonl', 'auditoria-integridade.json', 'privacidade.json', 'sobrealegacao.json', 'aptidao.json', 'rival/evidencias.jsonl', 'rival/03-temas-candidatos.md'].map((f) => [f, cx.escritos.has(f) ? 'sim' : 'N/A'])),
    ''
  ].join('\n')
}
