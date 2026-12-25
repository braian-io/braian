import { useEffect, useState, type ReactNode } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../api'
import { copy } from '../i18n'
import { Login } from '../shell'
import { StateNote } from '../states'
import { rememberOpenSharedView } from '../view-share'

export const Route = createFileRoute('/share/view/$token')({
  component: ShareViewEntry,
})

function ShareViewEntry() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return (
    <QueryClientProvider client={client}>
      <ShareViewPage />
    </QueryClientProvider>
  )
}

function ShareViewPage() {
  const { token } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get('/v1/me'), retry: false })
  const [error, setError] = useState('')
  useEffect(() => {
    if (me.isPending || !me.data || error) return
    let cancelled = false
    void api.post('/v1/share/views/{token}', { params: { path: { token } } })
      .then((view) => {
        if (cancelled) return
        const id = String(view?.id ?? '')
        if (!id) {
          setError(copy.viewShareNotFound)
          return
        }
        rememberOpenSharedView(id)
        navigate({ to: '/' })
      })
      .catch(() => {
        if (!cancelled) setError(copy.viewShareNotFound)
      })
    return () => {
      cancelled = true
    }
  }, [me.isPending, me.data, navigate, error, token])

  if (me.isPending && !me.data) {
    return <p className="pane-body">{copy.loading}</p>
  }
  if (!me.data) {
    return (
      <ShareFrame testId="view-share-sign-in">
        <p className="pane-body">{copy.viewShareSignInHint}</p>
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
      <ShareFrame testId="view-share-error">
        <StateNote tone="error" title={error} />
      </ShareFrame>
    )
  }
  return (
    <ShareFrame testId="view-share-opening">
      <StateNote tone="loading" title={copy.viewShareOpening} />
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
