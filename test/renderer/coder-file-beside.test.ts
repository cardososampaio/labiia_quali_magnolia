import { describe, expect, it } from 'vitest'
import { coderFilePath } from '../../src/renderer/labiia/agreement/beside'

describe('where a coder’s file is read from', () => {
  it('looks for a bare name beside the open project, on every system', () => {
    expect(coderFilePath('B.qdpx', 'C:\\Projetos\\açude\\meu.qdpx')).toBe('C:\\Projetos\\açude\\B.qdpx')
    expect(coderFilePath('B.qdpx', '/home/ana/meu.qdpx')).toBe('/home/ana/B.qdpx')
  })
  it('keeps the place of a file chosen by the person', () => {
    expect(coderFilePath('D:\\outra\\B.qdpx', 'C:\\Projetos\\meu.qdpx')).toBe('D:\\outra\\B.qdpx')
    expect(coderFilePath('/tmp/B.qdpx', '/home/ana/meu.qdpx')).toBe('/tmp/B.qdpx')
  })
  it('leaves the name as it is when the project has no file yet', () => {
    expect(coderFilePath('B.qdpx', null)).toBe('B.qdpx')
  })
})
