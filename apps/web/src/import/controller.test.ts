// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { copy } from '../i18n'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
  reportWriteError: vi.fn(),
}))

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api')
  return {
    ...actual,
    api: {
      get: mocks.get,
      post: mocks.post,
      put: mocks.put,
      patch: mocks.patch,
      delete: mocks.delete,
    },
  }
})

vi.mock('../write-error', async () => {
  const actual = await vi.importActual<typeof import('../write-error')>('../write-error')
  return { ...actual, reportWriteError: mocks.reportWriteError }
})

const sessionView = {
  id: 'sess-1',
  status: 'previewed',
  types: [],
  file_name: 'orders.csv',
  file_kind: 'csv',
  sheets: [],
  sheet_index: 0,
  headers: [],
  sample: [],
  rows_parsed: 0,
  parse_done: true,
  targets: [],
  proposal: null,
  mapping: null,
  counters: {},
  job_id: null,
  draft_id: null,
  error: null,
}

async function loadController() {
  vi.resetModules()
  return import('./controller')
}

describe('import session deletion', () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset()
    mocks.get.mockResolvedValue(sessionView)
  })

  it('deletes the session before clearing it from the UI', async () => {
    const controller = await loadController()
    await controller.attachImport('sess-1')
    expect(controller.getImportSnapshot().session?.id).toBe('sess-1')

    controller.discardImport()

    await vi.waitFor(() => expect(mocks.delete).toHaveBeenCalledWith('/v1/imports/{id}', {
      params: { path: { id: 'sess-1' } },
    }))
    await vi.waitFor(() => expect(controller.getImportSnapshot().session).toBeNull())
    expect(mocks.reportWriteError).not.toHaveBeenCalled()
  })

  it('keeps the session and surfaces the error when deletion fails', async () => {
    mocks.delete.mockRejectedValueOnce(new Error('delete failed'))
    const controller = await loadController()
    await controller.attachImport('sess-1')

    controller.discardImport()

    await vi.waitFor(() => expect(mocks.reportWriteError).toHaveBeenCalledTimes(1))
    expect(mocks.reportWriteError.mock.calls[0][0]).toBeInstanceOf(Error)
    expect(controller.getImportSnapshot().session?.id).toBe('sess-1')
  })
})

describe('import catalog', () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset()
    mocks.get.mockImplementation(() => Promise.resolve(sessionView))
    mocks.post.mockResolvedValue(sessionView)
    mocks.delete.mockResolvedValue(undefined)
  })

  it('uploads and follows the catalog selected when the file was chosen', async () => {
    const opened: string[] = []
    class FakeXHR {
      upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null }
      status = 201
      statusText = 'Created'
      responseText = JSON.stringify({ id: 'sess-1' })
      withCredentials = false
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      open(_method: string, url: string) {
        opened.push(url)
      }
      setRequestHeader() {}
      send() {
        this.onload?.()
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    try {
      const controller = await loadController()
      const scope = await import('../catalog-scope')
      const seen: string[] = []
      const catalogOf = () => scope.takeRequestCatalog() ?? ''
      mocks.get.mockImplementation(() => {
        seen.push(catalogOf())
        return Promise.resolve(sessionView)
      })
      mocks.post.mockImplementation(() => {
        seen.push(catalogOf())
        return Promise.resolve(sessionView)
      })
      controller.setImportCatalog('item')
      controller.dropImportFiles([new File(['sku,name\nA,Chair\n'], 'rows.csv', { type: 'text/csv' })])

      await vi.waitFor(() => expect(opened).toEqual(['/v1/catalogs/item/imports']))
      await vi.waitFor(() => expect(seen).toContain('item'))
      expect(controller.getImportSnapshot().catalogKey).toBe('item')

      controller.setImportCatalog('product')
      controller.setImportType('item')
      await vi.waitFor(() => expect(mocks.post).toHaveBeenCalled())
      expect(seen.at(-1)).toBe('item')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('fails the upload when the success body is not JSON', async () => {
    class FakeXHR {
      upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null }
      status = 201
      statusText = 'Created'
      responseText = 'not-json'
      withCredentials = false
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      ontimeout: (() => void) | null = null
      open() {}
      setRequestHeader() {}
      send() {
        this.onload?.()
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    try {
      const controller = await loadController()
      controller.setImportCatalog('item')
      controller.dropImportFiles([new File(['sku,name\nA,Chair\n'], 'rows.csv', { type: 'text/csv' })])
      await vi.waitFor(() => expect(controller.getImportSnapshot().phase).toBe('error'))
      expect(controller.getImportSnapshot().error).toBeTruthy()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('moves to error after consecutive poll failures', async () => {
    vi.useFakeTimers()
    try {
      mocks.get.mockResolvedValue({ ...sessionView, status: 'mapping' })
      const controller = await loadController()
      await controller.attachImport('sess-1')
      mocks.get.mockRejectedValue(new Error('network'))
      await vi.advanceTimersByTimeAsync(400 * 5)
      expect(controller.getImportSnapshot().phase).toBe('error')
      expect(controller.getImportSnapshot().error).toBe(copy.importPollFailed)
    } finally {
      vi.useRealTimers()
    }
  })
})
