import { useEffect, useMemo, useState } from 'react'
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

  const channels = listed.data ?? []
  const active = channels.find((channel) => channel.id === activeId) ?? null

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
      setDeleteName(null)
      setDeleteId(null)
      setActiveId(null)
      setCreating(false)
      await queryClient.invalidateQueries({ queryKey: ['channels', catalogKey] })
    } catch (reason: unknown) {
      setDeleteError(writeErrorMessage(reason) || copy.channelDeleteFailed)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="channels-admin catalog-admin catalog-admin-layout" data-testid="channels-view">
      <ChannelsTable
        catalogKey={catalogKey}
        assortments={assortmentRows}
        activeRowId={creating ? null : activeId}
        onActivateRow={(row) => {
          setCreating(false)
          setActiveId(row?.id ?? null)
        }}
        onNewRow={() => {
          setCreating(true)
          setActiveId(null)
        }}
      />
      <ChannelEditor
        catalogKey={catalogKey}
        channel={creating ? null : active}
        creating={creating}
        assortments={assortmentRows}
        onSaved={(saved: ChannelRecord) => {
          setCreating(false)
          setActiveId(saved.id)
        }}
      />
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
