import type { QueryClient } from '@tanstack/react-query'
import type { Json } from './api'

/** Newest cached `/v1/definitions` payload across all catalog-scoped query keys. */
export function cachedDefinitions(client: QueryClient): Json | undefined {
  for (const [, data] of client.getQueriesData<Json>({ queryKey: ['definitions'] })) {
    if (data) return data
  }
  return undefined
}