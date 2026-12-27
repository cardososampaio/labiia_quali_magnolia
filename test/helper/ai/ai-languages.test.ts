import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn(), emit: vi.fn(), register: vi.fn() }))

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { lugar, tv, tx, valorDe, chaveDe } from '../../../src/helper/ai/idioma'
import { noIdioma } from '../../../src/helper/ai/idioma-motor'
import { EN } from '../../../src/helper/ai/textos/en'
import { ES } from '../../../src/helper/ai/textos/es'
import { SECOES } from '../../../src/helper/ai/textos/secoes'
import { VALORES } from '../../../src/helper/ai/textos/valores'

const RAIZ = join(__dirname, '../../..')
const IA = join(RAIZ, 'src/helper/ai')
const SKILLS = join(RAIZ, 'resources/ai/analise-tematica-reflexiva')

const arquivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? arquivos(join(dir, n)) : [join(dir, n)]))

/** The key of every text the code passes to `tx`. */
function chavesDoCodigo(): Map<string, string> {
  const chaves = new Map<string, string>()
  for (const f of arquivos(IA).filter((x) => x.endsWith('.ts') && !/[\\/]textos[\\/]/.test(x))) {
    const fonte = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true)
    const texto = (n: ts.Expression): string | null =>
      ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)
        ? n.text
        : ts.isBinaryExpression(n)
          ? `${texto(n.left)}${texto(n.right)}`
          : null
    const ver = (n: ts.Node): void => {
      let chave: string | null = null
      if (ts.isCallExpression(n) && n.expression.getText() === 'tx') chave = texto(n.arguments[0]!)
      if (ts.isTaggedTemplateExpression(n) && n.tag.getText() === 'tx') {
        const t = n.template
        chave = ts.isNoSubstitutionTemplateLiteral(t) ? t.text : chaveDe([t.head.text, ...t.templateSpans.map((s) => s.literal.text)])
      }
      if (chave !== null) chaves.set(chave, f)
      ts.forEachChild(n, ver)
    }
    ver(fonte)
  }
  return chaves
}
const marcas = (s: string): string => (s.match(/\{\d+\}/g) ?? []).sort().join()

describe('textos das análises com IA em cada língua', () => {
  const chaves = chavesDoCodigo()
  for (const [l, catalogo] of [['es', ES], ['en', EN]] as const) {
    it(`todo texto do programa tem tradução em ${l}, com os mesmos valores no lugar`, () => {
      expect(chaves.size).toBeGreaterThan(800)
      expect([...chaves].filter(([k]) => !catalogo[k]).map(([k, f]) => `${f}: ${k}`)).toEqual([])
      expect(Object.keys(catalogo).filter((k) => !chaves.has(k))).toEqual([])
      expect(Object.entries(catalogo).filter(([k, v]) => marcas(k) !== marcas(v)).map(([k]) => k)).toEqual([])
    })

    // The original also brings its own tests, scripts and version notes, which
    // no analysis reads.
    it(`o método em ${l} tem todos os arquivos que a análise lê e as seções que os passos leem`, () => {
      const nomes = (d: string): string[] => arquivos(d).map((f) => f.slice(d.length).replace(/\\/g, '/')).filter((f) => /^\/(SKILL\.md|referencias|templates|scripts\/aptidao)/.test(f)).sort()
      expect(nomes(`${SKILLS}-${l}`)).toEqual(nomes(SKILLS))
      for (const [chave, titulo] of Object.entries(SECOES[l])) {
        const arquivo = chave.slice(0, chave.indexOf('|'))
        const caminho = join(`${SKILLS}-${l}`, arquivo)
        expect(existsSync(caminho), chave).toBe(true)
        const titulos = readFileSync(caminho, 'utf8').split(/\r?\n/).filter((x) => /^#+ /.test(x))
        expect(titulos.some((x) => x.replace(/^#+ /, '').startsWith(titulo)), `${chave} → ${titulo}`).toBe(true)
      }
    })

    // These methods go whole in every request: each language needs the same
    // sections, tables and report template as the original.
    it.each(['analise-tematica-rapida', 'teoria-fundamentada', 'analise-discurso'])(`%s em ${l} tem a mesma estrutura do original`, (pasta) => {
      const forma = (s: string): string[] => readFileSync(join(RAIZ, `resources/ai/${pasta}${s}`, 'SKILL.md'), 'utf8').split('\n').map((x) => /^(#+ |\|(?=.)|- |```|\*\*|\d)/.exec(x)?.[0] ?? (x.trim() ? 'texto' : ''))
      expect(forma(`-${l}`)).toEqual(forma(''))
    })

    it(`em ${l}, dois valores diferentes de uma lista nunca têm o mesmo nome`, () => {
      for (const lista of [['manter', 'revisar', 'dividir', 'fundir', 'abandonar'], ['forte', 'adequado', 'frágil', 'insuficiente'], ['restringir', 'cortar', 'manter'], ['manter', 'ampliar', 'fundir', 'dividir', 'virar subtema', 'reformular', 'descartar'], ['denso', 'moderado', 'restrito'], ['ativo', 'fundido', 'renomeado', 'dividido', 'recusado', 'residuo'], ['sustentada', 'plausível', 'conjectura'], ['derruba', 'limita', 'detalhe'], ['contraria', 'limita', 'não alcançada'], ['aceita', 'aceita em parte', 'recusa'], ['desenvolvida', 'parcial', 'frágil'], ['saturada no corpus', 'parcial', 'não saturada'], ['observada', 'relatada', 'inferida', 'desconhecida'], ['citação', 'repetição', 'reformulação', 'restrição', 'deslocamento', 'eco'], ['fala de quem pergunta', 'fora do assunto', 'concordância mínima', 'repetição', 'ininteligível']]) {
        const vistos = lista.map((v) => VALORES[v]?.[l] ?? v)
        expect(new Set(vistos).size, vistos.join()).toBe(lista.length)
      }
    })
  }

  it('o valor escrito pelo modelo é reconhecido na língua da análise e também em português', () => {
    noIdioma('en', () => {
      expect(tv('manter')).toBe('keep')
      expect(valorDe('Keep', ['manter', 'fundir'])).toBe('manter')
      expect(valorDe('fundir', ['manter', 'fundir'])).toBe('fundir')
      expect(valorDe('other', ['manter', 'fundir'])).toBeUndefined()
    })
  })

  it('o lugar no corpus é mostrado na língua da análise', () => {
    expect(noIdioma('es', () => lugar('linhas 2-4'))).toBe('líneas 2-4')
    expect(noIdioma('en', () => lugar('linha 2'))).toBe('line 2')
    expect(lugar('linha 2')).toBe('linha 2')
  })

  it('duas análises ao mesmo tempo, em línguas diferentes, não trocam de língua', async () => {
    const uma = (l: 'pt' | 'es' | 'en'): Promise<string> =>
      noIdioma(l, async () => {
        await new Promise((ok) => setTimeout(ok, 2))
        return tx('Pergunta de pesquisa')
      })
    expect(await Promise.all([uma('es'), uma('pt'), uma('en')])).toEqual([ES['Pergunta de pesquisa'], 'Pergunta de pesquisa', EN['Pergunta de pesquisa']])
  })
})
