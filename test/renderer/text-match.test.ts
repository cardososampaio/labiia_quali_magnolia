import { describe, it, expect } from 'vitest'
import { compile, findAll, PatternError, type MatchSpec } from '../../src/renderer/labiia/text-match'

// The one matcher behind every way of searching. Positions are code points,
// as selections count.

/** What `spec` finds in `text`, read back by the positions it reports. */
function found(text: string, spec: MatchSpec, forms?: string[]): string[] {
  const chars = Array.from(text)
  return findAll(compile(spec, forms), text).map((h) => {
    const at = chars.slice(h.start, h.end).join('')
    expect(at).toBe(h.form)
    return at
  })
}

const problem = (pattern: string): string => {
  try {
    compile({ pattern, mode: 'regex' })
    return ''
  } catch (err) {
    return (err as PatternError).problem
  }
}

describe('ignoring accents', () => {
  const spec: MatchSpec = { pattern: 'acao', mode: 'literal', foldAccents: true }

  it('finds accented words, composed or decomposed, marks included', () => {
    expect(found('A ação e a Ação.', spec)).toEqual(['ação', 'Ação'])
    const decomposed = 'A ação da reação'.normalize('NFD')
    expect(found(decomposed, spec)).toEqual(['ação', 'ação'].map((s) => s.normalize('NFD')))
    expect(found(decomposed, { ...spec, wholeWord: true })).toEqual(['ação'.normalize('NFD')])
  })

  it('takes ñ and ç for n and c only when asked', () => {
    expect(found('año ano', { pattern: 'ano', mode: 'literal', foldAccents: true })).toEqual(['año', 'ano'])
    expect(found('año ano', { pattern: 'ano', mode: 'literal' })).toEqual(['ano'])
    expect(found('aço', { pattern: 'aco', mode: 'literal' })).toEqual([])
  })

  it('finds an unaccented word with an accented search', () => {
    expect(found('Voce e você', { pattern: 'você', mode: 'literal', foldAccents: true })).toEqual(['Voce', 'você'])
  })

  it('places matches after emoji in code points', () => {
    const [hit] = findAll(compile(spec), '👩‍🏫 ação')
    expect([hit.start, hit.end]).toEqual([4, 8])
  })

  it('keeps matching case when asked', () => {
    expect(found('Ação ação', { ...spec, caseSensitive: true })).toEqual(['ação'])
  })
})

describe('wildcards', () => {
  const wild = (pattern: string, extra: Partial<MatchSpec> = {}): MatchSpec => ({ pattern, mode: 'wildcard', ...extra })

  it('matches whole words, in the three languages', () => {
    expect(found('A Escola, o escolar e a escolaridade; desescolarizar não.', wild('escol*'))).toEqual(['Escola', 'escolar', 'escolaridade'])
    expect(found('School, schools and preschool schooling', wild('school*'))).toEqual(['School', 'schools', 'schooling'])
    expect(found('La escuela, las escuelas, el escolar', wild('escuel*'))).toEqual(['escuela', 'escuelas'])
    expect(found('educação, ação, acaso', wild('*ção'))).toEqual(['educação', 'ação'])
  })

  it('takes ? as exactly one letter, decomposed accents included', () => {
    expect(found('cas casa caso casas cas1', wild('cas?'))).toEqual(['casa', 'caso'])
    expect(found('avó avô avós'.normalize('NFD'), wild('av?'))).toEqual(['avó', 'avô'].map((s) => s.normalize('NFD')))
  })

  it('matches several words in a row, and other characters as themselves', () => {
    expect(found('o ensino médio e o ensino médico, ensino a médios', wild('ensino médi*'))).toEqual(['ensino médio', 'ensino médico'])
    expect(found('(sic) sic [sic]', wild('(sic)'))).toEqual(['(sic)'])
    expect(found('a.b axb', wild('a.b'))).toEqual(['a.b'])
  })

  it('works with several stars, and without accents', () => {
    expect(found('paralelepípedo pipa', wild('p*l*p*', { foldAccents: true }))).toEqual(['paralelepípedo'])
    expect(found('PÚBLICAS', wild('public*', { foldAccents: true }))).toEqual(['PÚBLICAS'])
    expect(found('Escola escola', wild('escol*', { caseSensitive: true }))).toEqual(['escola'])
  })

  it('stays fast when many stars fail on a very long word', () => {
    const start = performance.now()
    expect(found('a'.repeat(50_000), wild('*a*a*a*a*a*b'))).toEqual([])
    expect(performance.now() - start).toBeLessThan(2000)
  })
})

describe('regular expressions', () => {
  const re = (pattern: string, extra: Partial<MatchSpec> = {}): MatchSpec => ({ pattern, mode: 'regex', ...extra })

  it('reads \\w as letters of any alphabet, accents included', () => {
    expect(found('Então, não: é isso_2', re('\\w+'))).toEqual(['Então', 'não', 'é', 'isso_2'])
    expect(found('dia 12/03/2024.', re('\\d{2}/\\d{2}/\\d{4}'))).toEqual(['12/03/2024'])
    expect(found('a-b c', re('[\\w-]+'))).toEqual(['a-b', 'c'])
    expect(found('a\u00a0b', re('a\\sb'))).toEqual(['a\u00a0b'])
  })

  it('takes \\b beside accented letters as a word boundary', () => {
    expect(found('é até pé É', re('\\bé\\b'))).toEqual(['é', 'É'])
    expect(found('mãe mamãe mães', re('\\bmãe\\b'))).toEqual(['mãe'])
    expect(found('ano anos plano', re('\\bano|plano\\b'))).toEqual(['ano', 'ano', 'plano'])
    expect(found('pão pães', re('\\b(pão|pães)\\b'))).toEqual(['pão', 'pães'])
  })

  it('searches paragraph by paragraph', () => {
    expect(found('um dois\r\ndois um', re('^\\w+'))).toEqual(['um', 'dois'])
    expect(found('um dois\ndois um', re('\\w+$'))).toEqual(['dois', 'um'])
    expect(found('um\ndois', re('um\\s+dois'))).toEqual([])
  })

  it('explains what it cannot run', () => {
    expect(problem('(abc')).toBe('syntax')
    expect(problem('a(?=b)')).toBe('lookaround')
    expect(problem('(?<!a)b')).toBe('lookaround')
    expect(problem('(a)\\1')).toBe('backreference')
    expect(problem('a\\Bc')).toBe('boundary')
    expect(problem('a'.repeat(2000))).toBe('tooLong')
  })

  it('finds nothing empty and does not loop on a pattern that matches nothing', () => {
    expect(found('bab', re('a*'))).toEqual(['a'])
    expect(found('abc', re('^'))).toEqual([])
    expect(found('abc', re('x?\\b'))).toEqual([])
  })

  it('is not slowed by a catastrophic pattern', () => {
    const start = performance.now()
    expect(found(`${'a'.repeat(100_000)}b`, re('(a+)+$'))).toEqual([])
    expect(performance.now() - start).toBeLessThan(3000)
  })

  it('can ignore accents and respect case', () => {
    expect(found('Ação acao', re('acao', { foldAccents: true }))).toEqual(['Ação', 'acao'])
    expect(found('Ação ação', re('ação', { caseSensitive: true }))).toEqual(['ação'])
    expect(found('ação'.normalize('NFD'), re('ação'))).toEqual(['ação'.normalize('NFD')])
  })
})

// `\b` and "whole word" answer as a JavaScript expression with lookarounds
// over every alphabet would, however RE2 is made to run them.
describe('word boundaries', () => {
  const W = '[\\p{L}\\p{M}\\p{Nd}_]'
  const B = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`
  const native = (pattern: string, text: string): string[] =>
    text.split('\n').flatMap((line) => [...line.matchAll(new RegExp(pattern.replace(/\\b/g, B).replace(/\\w/g, W), 'giu'))].map((m) => m[0]))

  it('agrees with native lookarounds on varied texts', () => {
    const patterns = [
      '\\ba\\w*', '\\w*ç\\b', '\\b\\w\\b', '\\b.+?\\b', '\\ba.*x\\b', '\\bé|x\\b', '(a|ab)\\b', '\\b[^-a]+', '[.,]\\b\\w+',
      '\\b,', '\\w+\\b\\s\\b\\w+', '^\\b\\w+', '\\w+\\b$', '\\d+\\b', '\\bx\\b|\\b \\b', 'a\\bx?,'
    ]
    const chars = ['a', 'b', 'é', 'x', 'ç', ' ', ' ', '.', ',', '-', '1', '_', '\n', '😀', '中']
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n
    for (let round = 0; round < 80; round++) {
      const text = Array.from({ length: rnd(30) }, () => chars[rnd(chars.length)]).join('')
      for (const pattern of patterns) {
        expect([pattern, text, found(text, { pattern, mode: 'regex' })]).toEqual([pattern, text, native(pattern, text)])
      }
    }
  })

  it('applies "whole word" to the match it chooses, not after choosing it', () => {
    const whole = (pattern: string, text: string) => found(text, { pattern, mode: 'regex', wholeWord: true })
    expect(whole('pa(o|os)', 'paos pao')).toEqual(['paos', 'pao'])
    expect(whole('aula.*', 'xaula aulas aula x')).toEqual(['aulas aula x'])
    expect(whole('a\\b', 'a a, a')).toEqual(['a', 'a', 'a'])
    expect(whole(',\\w+', 'x,y ,z')).toEqual([',y', ',z'])
    expect(whole('^um|dois$', 'um dois')).toEqual(['um', 'dois'])
  })

  it('finds text that already holds the characters used as markers', () => {
    expect(found('a\ue000b c\ue001', { pattern: '\\b[^ ]+', mode: 'regex' })).toEqual(['a\ue000b', 'c\ue001'])
  })
})

// A PDF or a transcription can come as one very long line.
describe('a very long line', () => {
  const short = 'abacaxi xaula banana '.repeat(2000)
  const long = 'abacaxi xaula banana '.repeat(9524)

  const timed = (text: string, pattern: string, wholeWord = false): number | string => {
    const start = performance.now()
    let out: number | string
    try {
      out = compile({ pattern, mode: 'regex', wholeWord }).spans(text).length
    } catch (err) {
      out = (err as PatternError).problem
    }
    expect(performance.now() - start).toBeLessThan(4000)
    return out
  }

  it('is searched in one pass when a boundary rules places out', () => {
    expect(timed(short, '\\baula.*')).toBe(0)
    expect(timed(long, '\\baula.*')).toBe(0)
    expect(timed(long, '\\ba.*z\\b')).toBe(0)
    expect(timed(long, 'aula.*', true)).toBe(0)
    expect(timed(long, 'a.*', true)).toBe(1)
    expect(timed(`${'a'.repeat(200_000)}b`, '(a+)+$')).toBe(0)
  })

  it('stops with an error, without part of the places, when finding them would take far too long', () => {
    expect(timed('a '.repeat(100_000), 'a.*z|a')).toBe('tooSlow')
  })
})

describe('inflections', () => {
  const lemma = (pattern: string): MatchSpec => ({ pattern, mode: 'lemma', language: 'pt' })

  it('finds any of the resolved forms as whole words', () => {
    const text = 'Fez e fizeram; satisfez, não. FAZER' + ' fazê'.normalize('NFD')
    expect(found(text, lemma('fazer'), ['fazer', 'fez', 'fizeram', 'fazê'])).toEqual(['Fez', 'fizeram', 'FAZER', 'fazê'.normalize('NFD')])
  })

  it('finds only the word itself when there are no forms', () => {
    expect(found('labiia labiias', lemma('labiia'))).toEqual(['labiia'])
  })

  it('finds forms of more than one word, and ignores accents when asked', () => {
    expect(found('ele deu-se conta', lemma('dar-se'), ['deu-se'])).toEqual(['deu-se'])
    expect(found('voces', { ...lemma('você'), foldAccents: true }, ['você', 'vocês'])).toEqual(['voces'])
  })
})
