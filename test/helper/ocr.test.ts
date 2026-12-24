/**
 * The text recognition of the helper.
 *
 * Reading real pages needs the language data and sample pages, which are not
 * in the repository: set OCR_TEST_DIR to a folder with `dl/tess-fast/`
 * (por, spa and eng `.traineddata` from tessdata_fast) and `pages/` (PNG
 * pages with `manifest.json`: file, truth). Without it those tests are skipped.
 */
import { existsSync, mkdtempSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, describe, expect, it } from 'vitest'
import { cancel, recognize, release } from '../../src/helper/ocr/engine'

const dir = process.env.OCR_TEST_DIR ?? ''
const data = join(dir, 'dl', 'tess-fast')
const pages = join(dir, 'pages')
const available = dir !== '' && existsSync(join(data, 'por.traineddata')) && existsSync(join(pages, 'manifest.json'))

afterAll(() => release())

describe('without language data', () => {
  const empty = mkdtempSync(join(tmpdir(), 'ocr-none-'))

  it('says so, and downloads nothing', async () => {
    await expect(recognize(empty, { jobId: 'a', image: '', languages: ['por'], dpi: 200 })).rejects.toThrow('ocr-no-data')
    await expect(recognize(empty, { jobId: 'a', image: '', languages: ['fra' as never], dpi: 200 })).rejects.toThrow('ocr-no-data')
  })

  it('reads nothing more of a cancelled recognition', async () => {
    cancel('gone')
    await expect(recognize(empty, { jobId: 'gone', image: '', languages: ['por'], dpi: 200 })).rejects.toThrow('ocr-cancelled')
  })
})

describe.skipIf(!available)('reading a page', () => {
  const file = 'por_foto2col_200.png'
  const image = (): string => readFileSync(join(pages, file)).toString('base64')
  const words = (text: string): string[] => text.toLowerCase().match(/\p{L}+/gu) ?? []

  it('reads a photographed page in two columns, with a shadow across it', async () => {
    const truth = (JSON.parse(readFileSync(join(pages, 'manifest.json'), 'utf8')) as { file: string; truth: string }[]).find((m) => m.file === file)!.truth
    let reported = 0
    const paragraphs = await recognize(data, { jobId: 'b', image: image(), languages: ['por'], dpi: 200 }, () => { reported++ })
    const read = paragraphs.flat(2)
    const found = new Set(words(read.map((w) => w.text).join(' ')))
    const expected = words(truth)
    expect(expected.filter((w) => found.has(w)).length / expected.length).toBeGreaterThan(0.9)
    expect(reported).toBeGreaterThan(0)
    expect(read[0].box).toHaveLength(4)
    expect(read.every((w) => w.confidence >= 0 && w.confidence <= 100)).toBe(true)
  }, 180_000)

  it('stops on Cancel and reads again afterwards', async () => {
    const stopped = recognize(data, { jobId: 'c', image: image(), languages: ['por'], dpi: 200 })
    setTimeout(() => cancel('c'), 1500)
    await expect(stopped).rejects.toThrow('ocr-cancelled')
    await expect(recognize(data, { jobId: 'd', image: Buffer.from('not an image').toString('base64'), languages: ['por'], dpi: 200 }))
      .rejects.toThrow('ocr-image')
    const again = await recognize(data, { jobId: 'e', image: image(), languages: ['por', 'eng'], dpi: 200 })
    expect(again.flat(2).length).toBeGreaterThan(400)
  }, 180_000)
})
