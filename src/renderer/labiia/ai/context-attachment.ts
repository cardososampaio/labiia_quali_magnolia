/**
 * The researcher's context attachment for a thematic analysis (the interview
 * guide, the data-collection instrument): plain text or Markdown as it is,
 * and Word, OpenDocument, Rich Text or PDF reduced to their text, since the
 * instrument often exists only as a document. The model reads only the text,
 * and at most `CONTEXT_MAX_BYTES` of it, so a long attachment does not crowd
 * out the corpus.
 */
import { invoke } from '@tauri-apps/api/core'
import { extractPdfText } from '../../platform/pdf-text'

/** Most text an attachment may give (UTF-8 bytes). */
export const CONTEXT_MAX_BYTES = 200 * 1024
/** Largest document file read for its text: images and layout make a short
 *  Word or PDF file much larger than its text. */
export const CONTEXT_FILE_MAX_BYTES = 20 * 1024 * 1024
/** The file picker's filter. */
export const CONTEXT_ACCEPT = '.txt,.md,.docx,.odt,.rtf,.pdf'

const PLAIN = /\.(txt|md)$/i
const DOCUMENT = /\.(docx|odt|rtf)$/i
const PDF = /\.pdf$/i

export type ContextAttachment = { name: string; text: string } | { errorKey: string }

export interface AttachmentReaders {
  /** The text of a PDF, read like the viewer reads it. */
  pdfText(bytes: Uint8Array): Promise<string>
  /** The text of a Word, OpenDocument or RTF file; rejects with a code. */
  documentText(bytes: Uint8Array, name: string): Promise<string>
}

export const defaultReaders: AttachmentReaders = {
  pdfText: async (bytes) => (await extractPdfText(bytes)).text,
  documentText: (bytes, name) => invoke<string>('ai_context_text', bytes, { headers: { 'x-file-name': encodeURIComponent(name) } })
}

async function fileText(file: File): Promise<string> {
  return typeof file.text === 'function' ? file.text() : new Response(file).text()
}

async function fileBytes(file: File): Promise<Uint8Array> {
  const buffer = typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : await new Response(file).arrayBuffer()
  return new Uint8Array(buffer)
}

/** Reads an attachment, or says why it cannot be used (a key under `labiia.ai.spec.*`). */
export async function readContextFile(file: File, readers: AttachmentReaders = defaultReaders): Promise<ContextAttachment> {
  const plain = PLAIN.test(file.name)
  const pdf = PDF.test(file.name)
  if (!plain && !pdf && !DOCUMENT.test(file.name)) return { errorKey: 'labiia.ai.spec.attachWrongType' }
  if (file.size > (plain ? CONTEXT_MAX_BYTES : CONTEXT_FILE_MAX_BYTES)) return { errorKey: 'labiia.ai.spec.attachTooBig' }
  let text: string
  try {
    text = plain ? await fileText(file) : pdf ? await readers.pdfText(await fileBytes(file)) : await readers.documentText(await fileBytes(file), file.name)
  } catch (err) {
    return { errorKey: err === 'old-word' ? 'labiia.ai.spec.attachOldWord' : 'labiia.ai.spec.attachUnreadable' }
  }
  if (!text.trim()) return { errorKey: pdf ? 'labiia.ai.spec.attachNoTextPdf' : 'labiia.ai.spec.attachNoText' }
  if (new TextEncoder().encode(text).length > CONTEXT_MAX_BYTES) return { errorKey: 'labiia.ai.spec.attachTooBig' }
  return { name: file.name, text }
}
