import { describe, expect, it, vi } from 'vitest'
import { CONTEXT_MAX_BYTES, readContextFile, type AttachmentReaders } from '../../../src/renderer/labiia/ai/context-attachment'

const file = (name: string, content: string | Uint8Array, size?: number): File => {
  const f = new File([content], name)
  if (size !== undefined) Object.defineProperty(f, 'size', { value: size })
  return f
}

const readers = (over: Partial<AttachmentReaders> = {}): AttachmentReaders => ({
  pdfText: vi.fn(async () => 'Roteiro em PDF'),
  documentText: vi.fn(async () => 'Roteiro em Word'),
  ...over
})

describe('context attachment', () => {
  it('keeps a text or Markdown file as it is', async () => {
    expect(await readContextFile(file('roteiro.md', '# Roteiro'), readers())).toEqual({ name: 'roteiro.md', text: '# Roteiro' })
  })

  it('reads a Word file and a PDF for their text, the instrument often exists only as a document', async () => {
    const r = readers()
    expect(await readContextFile(file('roteiro.docx', 'PK'), r)).toEqual({ name: 'roteiro.docx', text: 'Roteiro em Word' })
    expect(r.documentText).toHaveBeenCalledWith(expect.any(Uint8Array), 'roteiro.docx')
    expect(await readContextFile(file('Roteiro.PDF', '%PDF'), r)).toEqual({ name: 'Roteiro.PDF', text: 'Roteiro em PDF' })
  })

  it('refuses other kinds of file and says why a document cannot be used', async () => {
    expect(await readContextFile(file('foto.png', 'x'), readers())).toEqual({ errorKey: 'labiia.ai.spec.attachWrongType' })
    expect(await readContextFile(file('velho.docx', 'x'), readers({ documentText: () => Promise.reject('old-word') }))).toEqual({ errorKey: 'labiia.ai.spec.attachOldWord' })
    expect(await readContextFile(file('ruim.docx', 'x'), readers({ documentText: () => Promise.reject('unreadable') }))).toEqual({ errorKey: 'labiia.ai.spec.attachUnreadable' })
    expect(await readContextFile(file('scan.pdf', 'x'), readers({ pdfText: async () => '  \n ' }))).toEqual({ errorKey: 'labiia.ai.spec.attachNoTextPdf' })
  })

  it('limits the text the model reads, not the size of a document with images', async () => {
    // A 5 MB Word file with a short text is fine.
    expect(await readContextFile(file('com-imagens.docx', 'PK', 5 * 1024 * 1024), readers())).toMatchObject({ text: 'Roteiro em Word' })
    // A text file over the limit, or a document whose text is over it, is not.
    expect(await readContextFile(file('longo.txt', 'x', CONTEXT_MAX_BYTES + 1), readers())).toEqual({ errorKey: 'labiia.ai.spec.attachTooBig' })
    const long = 'á'.repeat(CONTEXT_MAX_BYTES / 2 + 1)
    expect(await readContextFile(file('longo.pdf', '%PDF'), readers({ pdfText: async () => long }))).toEqual({ errorKey: 'labiia.ai.spec.attachTooBig' })
    expect(await readContextFile(file('enorme.pdf', '%PDF', 21 * 1024 * 1024), readers())).toEqual({ errorKey: 'labiia.ai.spec.attachTooBig' })
  })
})
