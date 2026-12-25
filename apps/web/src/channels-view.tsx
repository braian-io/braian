import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { useCatalogsQuery } from './catalog-list'
import { ChannelDeleteDialog } from './channel-delete-dialog'
import { ChannelEditor } from './channel-editor'
import { ChannelsTable } from './channels-table'
import { deleteChannel, evaluateChannel, listChannels } from './channels-api'
import type { ChannelRecord } from './channels-model'
import { copy } from './i18n'
import { takePendingChannelsOpen } from './channels-runs'
import { publishChannelActive } from './ui-context'
import { writeErrorMessage } from './write-error'

export function ChannelsView({ catalogKey }: { catalogKey: string }) {
  const queryClient = useQueryClient()
  const listed = useQuery({
    queryKey: ['channels', catalogKey],
    queryFn: () => listChannels(catalogKey),
    enabled: catalogKey.length > 0,
  })
  const catalogs = useCatalogsQuery()
  const typeKey = catalogs.data?.find((row) => row.key === catalogKey)?.type_key ?? ''
  const assortments = useQuery({
    queryKey: ['assortments', typeKey],
    queryFn: () => api.get('/v1/assortments', { params: { query: typeKey ? { type: typeKey } : {} } }),
    enabled: catalogKey.length > 0,
  })
  const assortmentRows = useMemo(
    () => (assortments.data?.assortments ?? []).map((item) => ({
      id: String(item.id ?? ''),
      name: String(item.name ?? item.id ?? ''),
    })).filter((item) => item.id),
    [assortments.data],
  )
  const [activeId, setActiveId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteName, setDeleteName] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const deletedIds = useRef(new Set<string>())

  const channels = listed.data ?? []
  const active = channels.find((channel) => channel.id === activeId) ?? null
  const creatingRef = useRef(creating)
  const activeIdRef = useRef(activeId)
  creatingRef.current = creating
  activeIdRef.current = activeId

  const applyPending = () => {
    const pending = takePendingChannelsOpen()
    if (!pending) return
    if (pending.create) {
      setCreating(true)
      setActiveId(null)
      return
    }
    if (pending.channelId) {
      setCreating(false)
      setActiveId(pending.channelId)
    }
    if (pending.evaluate && pending.channelId) {
      void evaluateChannel(catalogKey, pending.channelId).then(() => {
        void queryClient.invalidateQueries({ queryKey: ['channel-status', catalogKey, pending.channelId] })
      })
    }
    if (pending.remove && pending.channelId) {
      const rows = queryClient.getQueryData<ChannelRecord[]>(['channels', catalogKey]) ?? listed.data ?? []
      const row = rows.find((channel) => channel.id === pending.channelId)
      setDeleteError('')
      setDeleteId(pending.channelId)
      setDeleteName(row?.name ?? pending.channelId)
    }
  }

  useEffect(() => {
    applyPending()
    const onOpen = () => applyPending()
    window.addEventListener('braian-open-channels-table', onOpen)
    return () => window.removeEventListener('braian-open-channels-table', onOpen)
  }, [catalogKey, queryClient])

  useEffect(() => {
    publishChannelActive(active ? { id: active.id, name: active.name } : creating ? { id: '', name: '' } : null)
    return () => publishChannelActive(null)
  }, [active, creating])

  const confirmDelete = async () => {
    const id = deleteId ?? active?.id
    if (!id) return
    setDeleting(true)
    setDeleteError('')
    try {
      await deleteChannel(catalogKey, id)
      const rows = queryClient.getQueryData<ChannelRecord[]>(['channels', catalogKey]) ?? listed.data ?? []
      const removed = rows.find((channel) => channel.id === id)
      deletedIds.current.add(id)
      queryClient.setQueryData<ChannelRecord[]>(
        ['channels', catalogKey],
        rows.filter((channel) => channel.id !== id),
      )
      flushSync(() => {
        setDeleteName(null)
        setDeleteId(null)
        setActiveId(null)
        setCreating(false)
      })
      await queryClient.cancelQueries({ queryKey: ['channel-status', catalogKey, id] })
      queryClient.removeQueries({ queryKey: ['channel-status', catalogKey, id] })
      if (removed?.key) {
        await queryClient.cancelQueries({ queryKey: ['channel-feed', catalogKey, removed.key] })
        queryClient.removeQueries({ queryKey: ['channel-feed', catalogKey, removed.key] })
      }
      await queryClient.invalidateQueries({ queryKey: ['channels', catalogKey] })
    } catch (reason: unknown) {
      setDeleteError(writeErrorMessage(reason) || copy.channelDeleteFailed)
    } finally {
      setDeleting(false)
    }
  }

  const editing = creating || Boolean(active)

  return (
    <div className="channels-admin catalog-admin" data-testid="channels-view">
      {editing ? (
        <>
          <button
            type="button"
            className="channel-back"
            data-testid="channel-back"
            onClick={() => {
              setCreating(false)
              setActiveId(null)
            }}
          >
            {copy.channelBack}
          </button>
          <ChannelEditor
            catalogKey={catalogKey}
            channel={creating ? null : active}
            creating={creating}
            assortments={assortmentRows}
            deletedIds={deletedIds}
            onSaved={(saved: ChannelRecord) => {
              const keepOpen = creatingRef.current || Boolean(activeIdRef.current)
              setCreating(false)
              if (keepOpen) setActiveId(saved.id)
            }}
          />
        </>
      ) : (
        <ChannelsTable
          catalogKey={catalogKey}
          assortments={assortmentRows}
          activeRowId={null}
          onActivateRow={(row) => {
            if (!row) return
            // Right-click activates the row to open the context menu; keep the table mounted.
            window.requestAnimationFrame(() => {
              if (document.querySelector('[data-testid="context-menu"]')) return
              setCreating(false)
              setActiveId(row.id)
            })
          }}
          onNewRow={() => {
            setCreating(true)
            setActiveId(null)
          }}
        />
      )}
      <ChannelDeleteDialog
        name={deleteName}
        busy={deleting}
        error={deleteError}
        onClose={() => {
          setDeleteName(null)
          setDeleteId(null)
        }}
        onConfirm={() => { void confirmDelete() }}
      />
    </div>
  )
}
