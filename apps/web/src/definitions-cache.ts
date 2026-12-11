import type { QueryClient } from '@tanstack/react-query'
import type { Json } from './api'
import { inCatalog } from './catalog-scope'
import { api } from './api'

/** Newest cached `/v1/definitions` payload across all catalog-scoped query keys. */
export function cachedDefinitions(client: QueryClient, catalogKey?: string): Json | undefined {
  if (catalogKey) {
    const scoped = client.getQueryData<Json>(['definitions', catalogKey])
    if (scoped) return scoped
  }
  for (const [, data] of client.getQueriesData<Json>({ queryKey: ['definitions'] })) {
    if (data) return data
  }
  return undefined
}

/** Cached definitions for `catalogKey`, fetched on demand when the shell must decide immediately. */
export async function loadDefinitions(client: QueryClient, catalogKey: string): Promise<Json | undefined> {
  const cached = cachedDefinitions(client, catalogKey)
  if (cached) return cached
  if (!catalogKey) return undefined
  const defs = await inCatalog(catalogKey, () => api.get('/v1/definitions'))
  client.setQueryData(['definitions', catalogKey], defs)
  return defs as Json
}