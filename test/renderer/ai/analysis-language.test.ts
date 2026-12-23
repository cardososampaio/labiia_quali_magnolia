import { describe, expect, it } from 'vitest'
import { analysisLanguage } from '../../../src/renderer/labiia/ai/analysis-language'
import { acSystem } from '../../../src/renderer/labiia/ai/ac-codebook'
import { draftMessage, draftSystem } from '../../../src/renderer/labiia/ai/ac-draft'

const categoria = { ref: 'K1', name: 'Costo', definition: 'lo que cuesta hablar', examplesPos: ['me dio miedo hablar'], examplesNeg: ['hablé'] }

describe('língua da análise com IA', () => {
  it('segue o idioma da interface; numa língua sem o método, a análise sai em inglês', () => {
    expect(['pt-BR', 'es', 'es-MX', 'en', 'fr'].map(analysisLanguage)).toEqual(['pt', 'es', 'es', 'en', 'en'])
  })

  it('as instruções da análise de conteúdo existem nas três línguas, com o livro e a pergunta', () => {
    const textos = (['pt', 'es', 'en'] as const).map((l) => acSystem([categoria] as never, false, '¿Quién habla?', l))
    expect(new Set(textos).size).toBe(3)
    for (const t of textos) {
      expect(t).toContain('¿Quién habla?')
      expect(t).toContain('lo que cuesta hablar')
      expect(t).not.toMatch(/\{\{|\bundefined\b/)
    }
    expect(textos[1]).not.toMatch(/\b(não|você|uma)\b/)
    expect(textos[2]).not.toMatch(/\b(não|você|uma)\b/)
  })

  it('o rascunho de definição de um código é pedido na língua da interface', () => {
    expect(new Set((['pt', 'es', 'en'] as const).map(draftSystem)).size).toBe(3)
    expect(new Set((['pt', 'es', 'en'] as const).map((l) => draftMessage('Costo', '¿Quién habla?', ['me dio miedo'], l))).size).toBe(3)
  })
})
