/**
 * Writing the evidence record and having it checked by the program's own
 * auditor. An excerpt the auditor does not find word for word at its place
 * becomes a paraphrase, which no theme may use as anchor and the report
 * cannot quote.
 */
import { tx } from '../idioma'
import { BLOCK_STATE_FILE, COVERAGE_FILE, coverageText, decisionsOf, verifiedPlaces } from '../blocks'
import { readWhole, writeProgramFile } from '../program-files'
import { auditar, escrever, lerJson, verificar, type Cx } from './contexto'
import type { Registro } from './registro'

export async function gravarRegistro(cx: Cx, reg: Registro, pasta = ''): Promise<{ literais: number; exatos: number }> {
  const literais = reg.excertos.filter((e) => e.forma === 'literal')
  let exatos = 0
  if (literais.length) {
    const linhas = literais.map((e) =>
      JSON.stringify({ citation_id: e.id, text: e.texto, source: reg.fontes.find((f) => f.id === e.fonte)!.arquivo, declared_locator: e.localizador })
    )
    await escrever(cx, `${pasta}citacoes.jsonl`, linhas.join('\n') + '\n')
    const saida = `${pasta}verificacao-citacoes.jsonl`
    await verificar(cx, { modo: 'verificar', input: `${pasta}citacoes.jsonl`, base: cx.pastaCorpus, output: saida })
    cx.escritos.add(saida)
    const estados = new Map<string, string>()
    for (const l of ((await readWhole(cx.runId, saida)) ?? '').split('\n')) {
      if (!l.trim()) continue
      const r = JSON.parse(l) as { citation_id?: string; status?: string }
      estados.set(String(r.citation_id), String(r.status))
    }
    for (const e of literais) {
      if (estados.get(e.id) === 'verified_exact') exatos++
      else e.forma = 'parafrase'
    }
  }
  // A paraphrase stands for no anchor: a theme that had it there loses it.
  for (const t of reg.temas) {
    if (t.ancoras) t.ancoras = t.ancoras.filter((q) => reg.literal(q))
    if (t.evidencia_decisiva) t.evidencia_decisiva = t.evidencia_decisiva.filter((q) => reg.literal(q))
  }
  await escrever(cx, `${pasta}evidencias.jsonl`, reg.texto())
  return { literais: literais.length, exatos }
}

export interface Integridade {
  erros: { codigo: string; mensagem: string; ref: string }[]
  alertas: { codigo: string; mensagem: string; ref: string }[]
  bruto: Record<string, unknown>
}

/** Runs the integrity audit on what exists now and reads its result. */
export async function integridade(cx: Cx, comRelatorio = false): Promise<Integridade> {
  const tem = (p: string): boolean => cx.escritos.has(p)
  await auditar(cx, {
    subcomando: 'integridade',
    registro: 'evidencias.jsonl',
    output: 'auditoria-integridade.json',
    saida: 'saida',
    templates: 'skill/templates',
    ...(tem('verificacao-citacoes.jsonl') ? { verificacao: 'verificacao-citacoes.jsonl' } : {}),
    ...(tem('leitura.jsonl') ? { manifesto: 'manifesto-corpus.jsonl', leitura: 'leitura.jsonl' } : {}),
    ...(comRelatorio ? { relatorio: ['saida/06-relatorio-final.md'] } : {})
  })
  cx.escritos.add('auditoria-integridade.json')
  const bruto = (await lerJson(cx, 'auditoria-integridade.json')) ?? { erros: [{ codigo: 'E01', mensagem: tx('a auditoria não pôde ser lida') }] }
  const itens = (k: string): Integridade['erros'] =>
    (Array.isArray(bruto[k]) ? (bruto[k] as Record<string, unknown>[]) : []).map((x) => ({ codigo: String(x.codigo ?? ''), mensagem: String(x.mensagem ?? x.texto ?? ''), ref: String(x.ref ?? '') }))
  return { erros: itens('erros'), alertas: itens('alertas'), bruto }
}

/** The computed gate of a phase: no error of the record. Errors about later
 *  phases (a theme without anchors before F5) are not of this phase. */
export async function computar(cx: Cx, fase: string, comRelatorio = false): Promise<Integridade> {
  const r = await integridade(cx, comRelatorio)
  const depois = fase === 'F4' ? new Set(['E07']) : new Set<string>()
  const erros = r.erros.filter((e) => !depois.has(e.codigo))
  cx.computados[fase] = {
    ok: erros.length === 0,
    texto: erros.length ? tx`${erros.length} erro(s) no registro: ${[...new Set(erros.map((e) => e.codigo))].join(', ')}` : tx('registro sem erros')
  }
  return r
}

export async function gravarCobertura(cx: Cx): Promise<string> {
  const texto = cx.estadosBloco.map((l) => JSON.stringify(l)).join('\n') + '\n'
  await writeProgramFile(cx.runId, BLOCK_STATE_FILE.slice('programa/'.length) as 'blocos-estado.jsonl', texto)
  const conferidas = (await readWhole(cx.runId, 'verificacao-citacoes.jsonl')) ?? ''
  const mapa = coverageText(cx.blocos, decisionsOf(texto, 'F2', 'principal'), verifiedPlaces(conferidas), conferidas ? ['verificacao-citacoes.jsonl'] : [])
  await writeProgramFile(cx.runId, COVERAGE_FILE.slice('programa/'.length) as 'cobertura.md', mapa)
  return mapa
}
