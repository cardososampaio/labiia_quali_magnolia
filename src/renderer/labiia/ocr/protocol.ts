/** What the program and the helper say to each other about text recognition. */

/** The languages whose recognition data the program knows how to get. */
export const OCR_LANGUAGES = ['por', 'spa', 'eng'] as const
export type OcrLanguage = (typeof OCR_LANGUAGES)[number]

/** A word as Tesseract read it, in the pixels of the image sent. */
export interface OcrWord {
  text: string
  /** 0 to 100. */
  confidence: number
  box: [x0: number, y0: number, x1: number, y1: number]
}

/** Paragraphs of lines of words, in reading order. */
export type OcrParagraphs = OcrWord[][][]

export interface OcrRequest {
  /** The same for every page of one recognition: what Cancel names. */
  jobId: string
  /** The page as PNG, base64. */
  image: string
  languages: OcrLanguage[]
  /** Pixels per inch of the image. */
  dpi: number
}
