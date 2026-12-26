import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import {
  DELETE_COUNT_TOTAL_TIMEOUT_MS,
  DeleteCountTimeoutError,
  loadDeleteCounts,
} from './delete-object-count'
import {
  notifyObjectsDeleted,
  OPEN_DELETE_OBJECTS,
  type DeleteCounts,
  type DeleteObjectRequest,
} from './delete-objects'
import { copy } from './i18n'
import { markObjectGone } from './object-gone'
import { writeErrorMessage } from './write-error'

type CountPhase = 'loading' | 'ready' | 'error'

export function DeleteObjectsHost() {
  const queryClient = useQueryClient()
  const [request, setRequest] = useState<DeleteObjectRequest | null>(null)
  const [counts, setCounts] = useState<DeleteCounts | null>(null)
  const [countPhase, setCountPhase] = useState<CountPhase>('loading')
  const [countError, setCountError] = useState('')
  const [countLoadKey, setCountLoadKey] = useState(0)
  const [deleteError, setDeleteError] = useState('')
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)

  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<DeleteObjectRequest>).detail
      if (!detail?.ids?.length) return
      generation.current += 1
      setRequest({ ids: [...detail.ids] })
      setCounts(null)
      setCountPhase('loading')
      setCountError('')
      setCountLoadKey((key) => key + 1)
      setDeleteError('')
      setBusy(false)
    }
    window.addEventListener(OPEN_DELETE_OBJECTS, open)
    return () => window.removeEventListener(OPEN_DELETE_OBJECTS, open)
  }, [])

  useEffect(() => {
    if (!request) return
    const current = generation.current
    const abort = new AbortController()
    const timer = setTimeout(() => {
      abort.abort(new DeleteCountTimeoutError())
    }, DELETE_COUNT_TOTAL_TIMEOUT_MS)
    setCountPhase('loading')
    setCountError('')
    setCounts(null)
    void loadDeleteCounts(request.ids, abort.signal).then((result) => {
      if (current !== generation.current) return
      clearTimeout(timer)
      if (result.ok) {
        setCounts(result.counts)
        setCountPhase('ready')
        setCountError(result.warning ?? '')
        return
      }
      setCounts(null)
      setCountPhase('error')
      setCountError(result.message)
    })
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [request, countLoadKey])

  if (!request) return null

  const close = () => {
    if (busy) return
    setRequest(null)
  }

  const retryCount = () => {
    if (busy) return
    setCountLoadKey((key) => key + 1)
  }

  const confirm = () => {
    if (countPhase !== 'ready' || !counts || busy) return
    setBusy(true)
    setDeleteError('')
    void (async () => {
      const deleted = [...request.ids]
      const skip = new Set(deleted)
      let failed = false
      const removed: string[] = []
      for (const id of deleted) {
        try {
          await api.delete('/v1/objects/{id}', { params: { path: { id } } })
          markObjectGone(queryClient, id)
          removed.push(id)
        } catch (reason) {
          setDeleteError(writeErrorMessage(reason) ?? copy.deleteObjectFailed)
          failed = true
          break
        }
      }
      const invalidateObjectReads = () =>
        queryClient.invalidateQueries({
          queryKey: ['object'],
          predicate: (query) => !skip.has(String(query.queryKey[1] ?? '')),
        })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['objects'] }),
        invalidateObjectReads(),
        queryClient.invalidateQueries({ queryKey: ['search'] }),
        queryClient.invalidateQueries({ queryKey: ['palette'] }),
        queryClient.invalidateQueries({ queryKey: ['trash'] }),
        queryClient.invalidateQueries({ queryKey: ['links'] }),
      ])
      setBusy(false)
      if (removed.length > 0) notifyObjectsDeleted(removed)
      if (!failed) {
        setRequest(null)
      }
    })()
  }

  const detailLines = counts
    ? [...new Set(counts.detail.filter((line) => line && line !== counts.sentence))]
    : []
  const countsLabel = countPhase === 'ready' && counts
    ? counts.sentence
    : countPhase === 'error'
      ? copy.deleteObjectCountFailed
      : copy.deleteObjectCounting

  return (
    <Dialog open onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent
        className="delete-objects"
        data-testid="delete-object-dialog"
        data-count-phase={countPhase}
      >
        <DialogTitle>{copy.deleteObjectTitle}</DialogTitle>
        <DialogDescription>{copy.deleteObjectDescription}</DialogDescription>
        {deleteError ? (
          <p className="error" role="alert" data-testid="delete-object-error">{deleteError}</p>
        ) : null}
        <p
          data-testid="delete-object-counts"
          data-count-ready={countPhase === 'ready' ? 'true' : 'false'}
          aria-busy={countPhase === 'loading'}
        >
          {countsLabel}
        </p>
        {countError ? (
          <p className="error" role="alert" data-testid="delete-object-count-error">{countError}</p>
        ) : null}
        {detailLines.length > 0 ? (
          <ul className="hint">
            {detailLines.map((line) => <li key={line}>{line}</li>)}
          </ul>
        ) : null}
        <div className="dialog-actions">
          {countPhase === 'error' ? (
            <Button
              type="button"
              variant="default"
              data-testid="delete-object-count-retry"
              disabled={busy}
              onClick={retryCount}
            >
              {copy.agentRetry}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="default"
            data-testid="cancel-delete-object"
            disabled={busy}
            autoFocus
            onClick={close}
          >
            {copy.cancel}
          </Button>
          <Button
            type="button"
            variant="danger"
            data-testid="confirm-delete-object"
            disabled={busy || countPhase !== 'ready'}
            onClick={confirm}
          >
            {copy.delete}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}