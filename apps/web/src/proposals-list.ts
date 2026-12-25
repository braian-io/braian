import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api, type Json } from './api'
import { uniqueNonEmpty } from './lib/unique'

export const PROPOSAL_LIST_PAGE = 50
export const OPEN_PROPOSAL_PAGE = 200

type ProposalListBody = {
  proposals?: Json[]
  total?: number
  pending?: Json
}

export function suggestionIndex(body: Json | undefined): Map<string, number> {
  const pending = (body?.pending as Json | undefined) ?? {}
  const objects = (pending.objects as Json[] | undefined) ?? []
  return new Map(objects.map((row) => [String(row.object_id), Number(row.count ?? 0)]))
}

export async function fetchProposalListPage(offset: number, limit: number, status?: string): Promise<ProposalListBody> {
  return api.get('/v1/proposals', {
    params: {
      query: {
        offset,
        limit,
        ...(status ? { status } : {}),
      },
    },
  }) as Promise<ProposalListBody>
}

/** Every open proposal id, not capped at the first API page. */
export async function fetchAllOpenProposalIds(): Promise<string[]> {
  const ids: string[] = []
  let offset = 0
  let total = Number.POSITIVE_INFINITY
  while (offset < total) {
    const body = await fetchProposalListPage(offset, OPEN_PROPOSAL_PAGE, 'open')
    total = Number(body.total ?? 0)
    const batch = ((body.proposals as Json[] | undefined) ?? [])
      .filter((item) => String(item.status ?? '') === 'open' && !item.session_id)
      .map((item) => String(item.id))
    ids.push(...batch)
    offset += ((body.proposals as Json[] | undefined) ?? []).length
    if (!batch.length) break
  }
  return uniqueNonEmpty(ids)
}

export function usePendingSuggestionCounts() {
  return useQuery({
    queryKey: ['proposals', 'pending-summary'],
    queryFn: () => fetchProposalListPage(0, 1, 'open'),
    select: (data) => suggestionIndex(data),
    refetchInterval: 5_000,
  })
}

export function useProposalListInfinite() {
  return useInfiniteQuery({
    queryKey: ['proposals', 'list'],
    queryFn: ({ pageParam }) => fetchProposalListPage(pageParam, PROPOSAL_LIST_PAGE),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const total = Number(lastPage.total ?? 0)
      const loaded = pages.reduce(
        (count, page) => count + (((page.proposals as Json[] | undefined) ?? []).length),
        0,
      )
      return loaded < total ? loaded : undefined
    },
  })
}