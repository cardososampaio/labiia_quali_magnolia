// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { openCodeMemo } from '../../src/renderer/labiia/code-tools/code-memo'
import { codeMemos, codePaths } from '../../src/renderer/labiia/code-tools/code-memo-lookup'
import { buildCodeMemosHtml } from '../../src/renderer/labiia/code-tools/CodebookMemos'
import { memoPlacer, groupMemos } from '../../src/renderer/utils/memo-places'
import { saveMemoFromWindow } from '../../src/renderer/app/window-messages'
import { memosWindowData } from '../../src/renderer/app/other-windows'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useMemoStore } from '../../src/renderer/stores/memo-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import type { Code, Memo, MemoEditInitData } from '../../src/renderer/models/types'

const openMemoEditWindow = vi.fn<(data: MemoEditInitData) => void>()
Object.assign(window, { api: { openMemoEditWindow, showMessage: vi.fn() } })

const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, children }) as Code
const memo = (guid: string, codeGuid: string, extra: Partial<Memo> = {}): Memo =>
  ({ guid, type: 'code', codeGuid, title: guid, content: 'text', createdDateTime: '2026-12-24T10:00:00Z', ...extra })
const CODES = [code('diet', 'Diet', [code('sugar', 'Sugar')]), code(SYSTEM_ROOT_GUID.cases, 'Cases', [code('ana', 'Ana')])]
const opened = () => openMemoEditWindow.mock.calls.at(-1)![0]

beforeEach(() => {
  openMemoEditWindow.mockClear()
  useProjectStore.getState().loadProject({ name: 'P', origin: 'x', users: [], filePath: '/p/a.qdpx' })
  useCodeStore.getState().setCodes(CODES)
  useMemoStore.setState({ memos: [] })
})

describe("a code's memo", () => {
  it('is new until saved, and then the same one is opened', () => {
    openCodeMemo('sugar')
    const draft = opened()
    expect(draft).toMatchObject({ isNew: true, memo: { type: 'code', codeGuid: 'sugar', title: 'Sugar' } })
    expect(useMemoStore.getState().memos).toEqual([])
    // Asking again before saving goes back to the same draft.
    openCodeMemo('sugar')
    expect(opened().memo.guid).toBe(draft.memo.guid)

    saveMemoFromWindow({ ...draft.memo, content: 'When.', _isNew: true } as Memo, { projectPath: '/p/a.qdpx' })
    openCodeMemo('sugar')
    expect(opened().isNew).toBeUndefined()
    expect(opened().memo).toMatchObject({ guid: draft.memo.guid, content: 'When.', codeGuid: 'sugar' })
    expect(useMemoStore.getState().memos).toHaveLength(1)
  })

  it('opens the first of several, which another program may bring', () => {
    useMemoStore.setState({ memos: [memo('one', 'diet'), memo('two', 'diet')] })
    openCodeMemo('diet')
    expect(opened().memo.guid).toBe('one')
    expect(codeMemos(useMemoStore.getState().memos).get('diet')!.map((m) => m.guid)).toEqual(['one', 'two'])
  })

  it("isn't made for a case or for a code that isn't there", () => {
    openCodeMemo('ana')
    openCodeMemo(SYSTEM_ROOT_GUID.cases)
    openCodeMemo('gone')
    expect(openMemoEditWindow).not.toHaveBeenCalled()
    expect([...codePaths(CODES).keys()]).toEqual(['diet', 'sugar'])
  })

  it('stays, still on its code, when the code is deleted, and comes back with it', () => {
    useMemoStore.setState({ memos: [memo('m', 'sugar')] })
    useCodeStore.getState().removeCode('sugar')
    let data = memosWindowData()
    expect(data.places.m).toMatchObject({ groupKey: 'codes', codeGone: true, canShow: false, detail: 'Code no longer in the project' })
    expect(data.memos[0]).toMatchObject({ type: 'code', codeGuid: 'sugar' })
    useCodeStore.getState().setCodes(CODES)
    data = memosWindowData()
    expect(data.places.m).toMatchObject({ groupKey: 'codes', detail: 'Code memo: Diet › Sugar' })
    expect(data.places.m.codeGone).toBeUndefined()
  })

  it('can be made a project memo, leaving the code', () => {
    useMemoStore.setState({ memos: [memo('m', 'sugar')] })
    useMemoStore.getState().changeMemoType('m', 'project')
    const changed = useMemoStore.getState().memos[0]
    expect(changed.type).toBe('project')
    expect(changed.codeGuid).toBeUndefined()
  })

  it('is listed with the other codes, after the project memos', () => {
    const memos = [
      memo('d', 'diet'),
      { guid: 'p', type: 'project', title: 'p', content: '', createdDateTime: '2026-12-24' } as Memo,
      { guid: 'q', type: 'saved-query', title: 'q', content: '', createdDateTime: '2026-12-24' } as Memo
    ]
    const place = memoPlacer({ sources: [], savedQueries: [], savedAnalyses: [], codes: CODES })
    const groups = groupMemos(memos, Object.fromEntries(memos.map((m) => [m.guid, place(m)])))
    expect(groups.map((g) => g.label)).toEqual(['Project', 'Codes', 'Saved Queries'])
  })

  it('goes into the codebook export as written, without anything that runs', () => {
    const html = buildCodeMemosHtml([{ title: 't', content: 'Count **naps** <script>x()</script>' }])
    expect(html).toContain('Code memo')
    expect(html).toContain('<strong>naps</strong>')
    expect(html).not.toContain('<script')
    expect(buildCodeMemosHtml(undefined)).toBe('')
  })
})
