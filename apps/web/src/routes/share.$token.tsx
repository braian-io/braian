import { useEffect, useState, type ReactNode } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../api'
import { copy } from '../i18n'
import { Login } from '../shell'
import { StateNote } from '../states'
import { openWorkspaceAfterRefetch, writeActiveWorkspaceId } from '../active-workspace'

export const Route = createFileRoute('/share/$token')({
  component: ShareEntry,
})

function ShareEntry() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return (
    <QueryClientProvider client={client}>
      <SharePage />
    </QueryClientProvider>
  )
}

function SharePage() {
  const { token } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get('/v1/me'), retry: false })
  const [error, setError] = useState('')
  useEffect(() => {
    if (me.isPending || !me.data || error) return
    let cancelled = false
    void api.post('/v1/share/{token}', { params: { path: { token } } })
      .then(async (workspace) => {
        if (cancelled) return
        const id = String(workspace.id ?? '')
        if (!id) {
          setError(copy.shareNotFound)
          return
        }
        const userId = me.data?.user_id
        if (userId) writeActiveWorkspaceId(userId, id)
        await openWorkspaceAfterRefetch(id, () => queryClient.invalidateQueries({ queryKey: ['workspaces'] }), () => undefined)
        navigate({ to: '/', search: { ws: id } })
      })
      .catch(() => {
        if (!cancelled) setError(copy.shareNotFound)
      })
    return () => {
      cancelled = true
    }
  }, [me.isPending, me.data, navigate, error, queryClient, token])

  if (me.isPending && !me.data) {
    return <p className="pane-body">{copy.loading}</p>
  }
  if (!me.data) {
    return (
      <ShareFrame testId="share-sign-in">
        <p className="pane-body">{copy.shareSignInHint}</p>
        <Login
          onDone={() => {
            setError('')
            void queryClient.invalidateQueries({ queryKey: ['me'] })
          }}
        />
      </ShareFrame>
    )
  }
  if (error) {
    return (
      <ShareFrame testId="share-error">
        <StateNote tone="error" title={error} />
      </ShareFrame>
    )
  }
  return (
    <ShareFrame testId="share-opening">
      <StateNote tone="loading" title={copy.shareOpening} />
    </ShareFrame>
  )
}

function ShareFrame({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div className="login" data-testid={testId}>
      {children}
    </div>
  )
}