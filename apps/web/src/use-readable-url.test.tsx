// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MASTER_CATALOG_ID } from './catalog-ref'
import type { ObjectKeyPage } from './url-object'
import { objectTokenFor, shortId } from './url-public'
import { useReadableUrl } from './use-readable-url'

const product = '018f0000-0000-7000-8000-0000000000aa'
const article = '018f0000-0000-7000-8000-0000000000bb'
const workspace = '018f2000-0000-7000-8000-000000000003'
const view = '018f2000-0000-7000-8000-000000000010'
const key = 'ART/Æ& +'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function catalogs(rows?: unknown) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (String(url).includes('/v1/catalogs')) {
      return new Response(JSON.stringify(rows ?? [
        { id: MASTER_CATALOG_ID, key: 'product', name: 'Product' },
      ]))
    }
    return new Response('not found', { status: 404 })
  }))
}

function page(rows: Array<{ id: string; key: string | null }>): ObjectKeyPage {
  return { rows, complete: true }
}

function setup(
  search: Record<string, string>,
  list: (catalog: string, key: string, typeKey?: string | null) => Promise<ObjectKeyPage>,
  listById: (catalog: string, suffix: string, typeKey?: string | null) => Promise<ObjectKeyPage> =
    async () => page([]),
  extra: {
    objectTypeKey?: string | null
    viewTypeKey?: (viewId: string) => string | null
    catalogRows?: unknown
    catalogId?: string
  } = {},
) {
  catalogs(extra.catalogRows)
  const navigate = vi.fn()
  const applyObject = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const hook = renderHook<void, {
    search: Record<string, string>
    objectId: string | null
    objectKey: string | null
    objectLoaded: boolean
    objectFailed?: boolean
  }>(
    (props) => {
      useReadableUrl({
        search: props.search,
        ready: true,
        catalogsEnabled: true,
        workspaceId: workspace,
        workspaces: [{ id: workspace, label: 'Products' }],
        viewId: view,
        views: [{ id: view, label: 'Products' }],
        openViewIds: [view],
        catalogId: extra.catalogId ?? MASTER_CATALOG_ID,
        objectTypeKey: extra.objectTypeKey === undefined ? 'product' : extra.objectTypeKey,
        viewTypeKey: extra.viewTypeKey,
        objectId: props.objectId,
        objectKey: props.objectKey,
        objectLoaded: props.objectLoaded,
        objectFailed: props.objectFailed,
        navigate,
        applyWorkspace: () => undefined,
        applyView: () => undefined,
        applyCatalog: () => undefined,
        applyObject,
        listObjects: list,
        listObjectsByIdSuffix: listById,
      })
    },
    {
      wrapper,
      initialProps: {
        search,
        objectId: null as string | null,
        objectKey: null as string | null,
        objectLoaded: false,
      },
    },
  )
  return { navigate, applyObject, rerender: hook.rerender }
}

describe('readable URL sync', () => {
  it('writes slugs and the object key, not uuids', async () => {
    const list = vi.fn(async () => page([]))
    const hook = setup({}, list)
    await waitFor(() => expect(hook.navigate).toHaveBeenCalled())
    expect(hook.navigate).toHaveBeenCalledWith({
      search: { ws: 'products', view: 'products', catalog: 'product' },
      replace: true,
    })
    const written = JSON.stringify(hook.navigate.mock.calls)
    expect(written).not.toContain(workspace)
    expect(written).not.toContain(view)
    expect(written).not.toContain(MASTER_CATALOG_ID)

    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product' },
      objectId: product,
      objectKey: key,
      objectLoaded: true,
    })
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string } }
      expect(last.search.object).toBe(key)
    })
  })

  it('escapes a literal tilde in a typed SKU when writing the URL', async () => {
    const list = vi.fn(async () => page([]))
    const hook = setup({}, list)
    await waitFor(() => expect(hook.navigate).toHaveBeenCalled())
    hook.navigate.mockClear()

    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product' },
      objectId: product,
      objectKey: 'A~deadbeef',
      objectLoaded: true,
    })
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string } }
      expect(last.search.object).toBe('A~~deadbeef')
    })
  })

  it('opens a typed SKU with a literal tilde instead of reading it as a suffix', async () => {
    const tildeKey = 'A~deadbeef'
    const list = vi.fn(async (_catalog: string, key: string) => {
      if (key === tildeKey) return page([{ id: product, key: tildeKey }])
      return page([])
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: 'A~~deadbeef',
    }, list)
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(product))
    expect(list).toHaveBeenCalledWith('product', tildeKey, 'product')
  })

  it('opens a direct key link and ignores a uuid', async () => {
    const list = vi.fn(async (_catalog: string, key: string) => {
      if (key === 'ART-1') return page([{ id: product, key: 'ART-1' }])
      return page([])
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: 'ART-1',
    }, list)
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(product))
    expect(list).toHaveBeenCalledWith('product', 'ART-1', 'product')

    hook.applyObject.mockClear()
    hook.rerender({
      search: {
        ws: 'products',
        view: 'products',
        catalog: 'product',
        object: product,
      },
      objectId: null,
      objectKey: null,
      objectLoaded: false,
    })
    await waitFor(() => expect(list).toHaveBeenCalledWith('product', product, 'product'))
    expect(hook.applyObject).not.toHaveBeenCalled()
  })

  it('resolves a shared key inside the product type and not as the article', async () => {
    const list = vi.fn(async (_catalog: string, key: string, typeKey?: string | null) => {
      if (key === 'SAME' && typeKey === 'product') return page([{ id: product, key: 'SAME' }])
      return page([{ id: product, key: 'SAME' }, { id: article, key: 'SAME' }])
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: 'SAME',
    }, list)
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(product))
    expect(hook.applyObject).not.toHaveBeenCalledWith(article)
  })

  it('resolves a shared bare key in the item catalog as the article even when focus type is product', async () => {
    const list = vi.fn(async (catalog: string, key: string, typeKey?: string | null) => {
      if (catalog === 'item' && key === 'DUP' && typeKey === 'article') return page([{ id: article, key: 'DUP' }])
      if (catalog === 'product' && key === 'DUP' && typeKey === 'product') return page([{ id: product, key: 'DUP' }])
      return page([])
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'item',
      object: 'DUP',
    }, list, async () => page([]), {
      objectTypeKey: 'product',
      viewTypeKey: () => 'article',
      catalogId: '018f1000-0000-7000-8000-00000000c011',
      catalogRows: [
        { id: MASTER_CATALOG_ID, key: 'product', name: 'Product', type_key: 'product' },
        { id: '018f1000-0000-7000-8000-00000000c011', key: 'item', name: 'Item', type_key: 'article' },
      ],
    })
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(article))
    expect(list).toHaveBeenCalledWith('item', 'DUP', 'article')
    expect(hook.applyObject).not.toHaveBeenCalledWith(product)
  })

  it('opens a short id when the same key lives in another catalog', async () => {
    const rows = [
      { id: product, key: 'DUP' },
      { id: article, key: 'DUP' },
    ]
    const token = objectTokenFor({ id: article, key: 'DUP' }, rows)
    expect(token).toContain('~')
    const list = vi.fn(async (catalog: string) => {
      if (catalog === 'product') return page([{ id: product, key: 'DUP' }])
      if (catalog === 'item') return page([{ id: article, key: 'DUP' }])
      return page([])
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'item',
      object: token!,
    }, list, async () => page([]), {
      objectTypeKey: null,
      catalogId: '018f1000-0000-7000-8000-00000000c011',
      catalogRows: [
        { id: MASTER_CATALOG_ID, key: 'product', name: 'Product', type_key: 'product' },
        { id: '018f1000-0000-7000-8000-00000000c011', key: 'item', name: 'Item', type_key: 'article' },
      ],
    })
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(article))
    expect(hook.applyObject).not.toHaveBeenCalledWith(product)
  })

  it('resolves a collision suffix without narrowing the peer group by catalog type', async () => {
    const rows = [
      { id: product, key: 'DUP' },
      { id: article, key: 'DUP' },
    ]
    const token = objectTokenFor({ id: article, key: 'DUP' }, rows)
    expect(token).toContain('~')
    const list = vi.fn(async (catalog: string, key: string, typeKey?: string | null) => {
      if (!typeKey && key === 'DUP') {
        if (catalog === 'product') return page([{ id: product, key: 'DUP' }])
        if (catalog === 'item') return page([{ id: article, key: 'DUP' }])
      }
      return page([])
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'item',
      object: token!,
    }, list, async () => page([]), {
      objectTypeKey: null,
      viewTypeKey: () => null,
      catalogId: '018f1000-0000-7000-8000-00000000c011',
      catalogRows: [
        { id: MASTER_CATALOG_ID, key: 'product', name: 'Product', type_key: 'product' },
        { id: '018f1000-0000-7000-8000-00000000c011', key: 'item', name: 'Item', type_key: 'article' },
      ],
    })
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(article))
    expect(list).toHaveBeenCalledWith('item', 'DUP', null)
    expect(list).toHaveBeenCalledWith('product', 'DUP', null)
  })

  it('opens a keyless row through its short id fallback', async () => {
    const link = '018f0000-0000-7000-8000-00000000abcd'
    const token = `~${shortId(link)}`
    const list = vi.fn(async () => page([]))
    const listById = vi.fn(async () => page([{ id: link, key: null }]))
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: token,
    }, list, listById)
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(link))
    expect(listById).toHaveBeenCalledWith('product', shortId(link), null)
    expect(list).not.toHaveBeenCalled()
  })

  it('writes an extended keyless token and roundtrips it from that token', async () => {
    const first = '018f0000-0000-7000-8000-0000aaaa12345678'
    const second = '018f0000-0000-7000-8000-0000bbbb12345678'
    const rows = [{ id: first, key: null }, { id: second, key: null }]
    const token = objectTokenFor(rows[0], rows)!
    expect(token).not.toBe(`~${shortId(first)}`)
    expect(token.slice(1)).toHaveLength(12)
    const list = vi.fn(async () => page([]))
    const listById = vi.fn(async () => page(rows))
    const hook = setup({ ws: 'products', view: 'products', catalog: 'product' }, list, listById)

    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product' },
      objectId: first,
      objectKey: null,
      objectLoaded: true,
    })
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string } }
      expect(last.search.object).toBe(token)
    })
    expect(listById).toHaveBeenCalledWith('product', shortId(first), null)
  })

  it('opens a colliding keyless row from its emitted extended token', async () => {
    const first = '018f0000-0000-7000-8000-0000aaaa12345678'
    const second = '018f0000-0000-7000-8000-0000bbbb12345678'
    const rows = [{ id: first, key: null }, { id: second, key: null }]
    const token = objectTokenFor(rows[1], rows)!
    const list = vi.fn(async () => page([]))
    const listById = vi.fn(async () => page(rows))
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: token,
    }, list, listById)
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(second))
    expect(listById).toHaveBeenCalledWith('product', shortId(first), null)
    expect(list).not.toHaveBeenCalled()
  })

  it('fails closed on the shared short tail of a keyless collision', async () => {
    const first = '018f0000-0000-7000-8000-0000aaaa12345678'
    const second = '018f0000-0000-7000-8000-0000bbbb12345678'
    const rows = [{ id: first, key: null }, { id: second, key: null }]
    const list = vi.fn(async () => page([]))
    const listById = vi.fn(async () => page(rows))
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: `~${shortId(first)}`,
    }, list, listById)
    await waitFor(() => expect(listById).toHaveBeenCalledWith('product', shortId(first), null))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(hook.applyObject).not.toHaveBeenCalled()
  })

  it('ignores an async lookup that finishes after the selection moved on', async () => {
    const pending: Record<string, (value: ObjectKeyPage) => void> = {}
    const list = vi.fn((_catalog: string, key: string) => new Promise<ObjectKeyPage>((resolve) => {
      pending[key] = resolve
    }))
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: 'OLD',
    }, list)
    await waitFor(() => expect(pending.OLD).toBeTruthy())

    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product', object: 'NEW' },
      objectId: null,
      objectKey: null,
      objectLoaded: false,
    })
    await waitFor(() => expect(pending.NEW).toBeTruthy())
    hook.applyObject.mockClear()

    pending.OLD(page([{ id: product, key: 'OLD' }]))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(hook.applyObject).not.toHaveBeenCalledWith(product)

    const next = '018f0000-0000-7000-8000-0000000000cc'
    pending.NEW(page([{ id: next, key: 'NEW' }]))
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(next))
  })

  it('resolves a direct link after workspace/view/type settle and a row auto-selects', async () => {
    catalogs()
    let resolveList!: (value: ObjectKeyPage) => void
    const list = vi.fn(() => new Promise<ObjectKeyPage>((resolve) => {
      resolveList = resolve
    }))
    const navigate = vi.fn()
    const applyObject = vi.fn()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    type Props = {
      ready: boolean
      workspaceId: string | null
      viewId: string | null
      objectTypeKey: string | null
      objectId: string | null
    }
    const search = { ws: 'products', view: 'products', catalog: 'product', object: key }
    const hook = renderHook(
      (props: Props) => useReadableUrl({
        search,
        ready: props.ready,
        catalogsEnabled: true,
        workspaceId: props.workspaceId,
        workspaces: [{ id: workspace, label: 'Products' }],
        viewId: props.viewId,
        views: [{ id: view, label: 'Products' }],
        openViewIds: props.viewId ? [props.viewId] : [],
        catalogId: MASTER_CATALOG_ID,
        objectTypeKey: props.objectTypeKey,
        objectId: props.objectId,
        objectKey: null,
        objectLoaded: false,
        navigate,
        applyWorkspace: () => undefined,
        applyView: () => undefined,
        applyCatalog: () => undefined,
        applyObject,
        listObjects: list,
        listObjectsByIdSuffix: async () => page([]),
      }),
      {
        wrapper,
        initialProps: {
          ready: false,
          workspaceId: null as string | null,
          viewId: null as string | null,
          objectTypeKey: null as string | null,
          objectId: null as string | null,
        },
      },
    )

    hook.rerender({ ready: true, workspaceId: null, viewId: null, objectTypeKey: null, objectId: null })
    hook.rerender({ ready: true, workspaceId: workspace, viewId: null, objectTypeKey: null, objectId: null })
    hook.rerender({ ready: true, workspaceId: workspace, viewId: view, objectTypeKey: 'product', objectId: null })
    await waitFor(() => expect(list).toHaveBeenCalledWith('product', key, 'product'))

    const other = '018f0000-0000-7000-8000-0000000000ff'
    hook.rerender({ ready: true, workspaceId: workspace, viewId: view, objectTypeKey: 'product', objectId: other })

    resolveList(page([{ id: product, key }]))
    await waitFor(() => expect(applyObject).toHaveBeenCalledWith(product))
  })

  it('keeps the URL object pin while another object is already selected', async () => {
    const first = '018f0000-0000-7000-8000-0000000000ee'
    const second = '018f0000-0000-7000-8000-0000000000ff'
    const list = vi.fn(async (_catalog: string, key: string) => {
      if (key === 'FIRST') return page([{ id: first, key: 'FIRST' }])
      return page([])
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: 'FIRST',
    }, list)
    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product', object: 'FIRST' },
      objectId: second,
      objectKey: 'SECOND',
      objectLoaded: true,
    })
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(first))
    expect(hook.applyObject).not.toHaveBeenCalledWith(second)
  })

  it('resolves a direct link in the type of the view named by the URL', async () => {
    const list = vi.fn(async (_catalog: string, key: string, typeKey?: string | null) => {
      if (key === 'SAME' && typeKey === 'product') return page([{ id: product, key: 'SAME' }])
      return page([])
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: 'SAME',
    }, list, async () => page([]), {
      // The persisted focus (and so the detail list) may be another type.
      objectTypeKey: 'article',
      viewTypeKey: (viewId) => viewId === view ? 'product' : null,
    })
    await waitFor(() => expect(hook.applyObject).toHaveBeenCalledWith(product))
    expect(list).toHaveBeenCalledWith('product', 'SAME', 'product')
    expect(list).not.toHaveBeenCalledWith('product', 'SAME', 'article')
  })

  it('keeps the current object token while the next object loads, so Back has no empty step', async () => {
    const list = vi.fn(async () => page([]))
    const first = '018f0000-0000-7000-8000-0000000000cc'
    const second = '018f0000-0000-7000-8000-0000000000dd'
    const hook = setup({ ws: 'products', view: 'products', catalog: 'product' }, list)
    await new Promise((resolve) => setTimeout(resolve, 20))
    hook.navigate.mockClear()

    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product' },
      objectId: first,
      objectKey: 'FIRST',
      objectLoaded: true,
    })
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string } }
      expect(last.search.object).toBe('FIRST')
    })

    hook.navigate.mockClear()
    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product', object: 'FIRST' },
      objectId: second,
      objectKey: null,
      objectLoaded: false,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(hook.navigate).not.toHaveBeenCalled()

    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product', object: 'FIRST' },
      objectId: second,
      objectKey: 'SECOND',
      objectLoaded: true,
    })
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string }; replace: boolean }
      expect(last.search.object).toBe('SECOND')
      expect(last.replace).toBe(false)
    })
  })

  it('shows the object being loaded when that read fails, not the previous token', async () => {
    const list = vi.fn(async () => page([]))
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: 'FIRST',
    }, list)
    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product', object: 'FIRST' },
      objectId: article,
      objectKey: 'SECOND',
      objectLoaded: false,
      objectFailed: true,
    })
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string } }
      expect(last.search.object).toBe('SECOND')
    })
  })

  it('replaces history when a rename changes the token for the same object', async () => {
    const list = vi.fn(async () => page([]))
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
      object: 'OLD',
    }, list)
    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product', object: 'OLD' },
      objectId: product,
      objectKey: 'OLD',
      objectLoaded: true,
    })
    hook.navigate.mockClear()

    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product', object: 'OLD' },
      objectId: product,
      objectKey: 'NEW',
      objectLoaded: true,
    })
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string }; replace: boolean }
      expect(last.search.object).toBe('NEW')
      expect(last.replace).toBe(true)
    })
  })

  it('keeps the rename replace when the duplicate check is still loading', async () => {
    let resolveNew!: (value: ObjectKeyPage) => void
    const list = vi.fn((_catalog: string, key: string) => {
      if (key === 'NEW') return new Promise<ObjectKeyPage>((resolve) => { resolveNew = resolve })
      return Promise.resolve(page([{ id: product, key: 'OLD' }]))
    })
    const hook = setup({
      ws: 'products',
      view: 'products',
      catalog: 'product',
    }, list, async () => page([]), { objectTypeKey: null })
    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product' },
      objectId: product,
      objectKey: 'OLD',
      objectLoaded: true,
    })
    await waitFor(() => expect(list).toHaveBeenCalledWith('product', 'OLD'))
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string } }
      expect(last.search.object).toBe('OLD')
    })
    hook.navigate.mockClear()

    hook.rerender({
      search: { ws: 'products', view: 'products', catalog: 'product', object: 'OLD' },
      objectId: product,
      objectKey: 'NEW',
      objectLoaded: true,
    })
    await waitFor(() => expect(list).toHaveBeenCalledWith('product', 'NEW'))
    expect(hook.navigate).not.toHaveBeenCalled()

    resolveNew(page([{ id: product, key: 'NEW' }]))
    await waitFor(() => {
      const last = hook.navigate.mock.calls.at(-1)?.[0] as { search: { object?: string }; replace: boolean }
      expect(last.search.object).toBe('NEW')
      expect(last.replace).toBe(true)
    })
  })
})
