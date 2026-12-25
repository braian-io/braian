import { useMemo, useRef, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { channelStatus, listChannels } from './channels-api'
import type { ChannelRecord, ChannelStatusCounts } from './channels-model'
import { copy } from './i18n'
import { formatCount } from './format'
import { StandardEditableTable, type StandardColumn } from './standard-editable-table'
import { StateNote } from './states'

export type ChannelTableRow = {
  id: string
  name: string
  assortment: string
  mode: string
  published: string
  incomplete: string
  removed: string
}

export function ChannelsTable({
  catalogKey,
  assortments,
  activeRowId,
  onActivateRow,
  onNewRow,
}: {
  catalogKey: string
  assortments: Array<{ id: string; name: string }>
  activeRowId: string | null
  onActivateRow: (row: ChannelRecord | null) => void
  onNewRow: () => void
}) {
  const [filter, setFilter] = useState('')
  const listed = useQuery({
    queryKey: ['channels', catalogKey],
    queryFn: () => listChannels(catalogKey),
    enabled: catalogKey.length > 0,
  })
  const channels = listed.data ?? []
  const counts = useQueries({
    queries: channels.map((channel) => ({
      queryKey: ['channel-status', catalogKey, channel.id],
      queryFn: ({ signal }) => channelStatus(catalogKey, channel.id, undefined, signal),
      enabled: catalogKey.length > 0,
    })),
  })
  const assortmentName = useMemo(() => {
    const map = new Map(assortments.map((item) => [item.id, item.name]))
    return (id: string) => map.get(id) || id
  }, [assortments])

  const rows: ChannelTableRow[] = channels.map((channel, index) => {
    const page = counts[index]?.data
    const pending = counts[index]?.isPending
    const failed = counts[index]?.isError
    return {
      id: channel.id,
      name: channel.name,
      assortment: assortmentName(channel.assortmentId),
      mode: channel.mode === 'manual' ? copy.channelModeManual : copy.channelModeAuto,
      published: countCell(page, pending, failed, 'published'),
      incomplete: countCell(page, pending, failed, 'incomplete'),
      removed: countCell(page, pending, failed, 'removed'),
    }
  })

  const byId = useRef(new Map<string, ChannelRecord>())
  byId.current = new Map(channels.map((channel) => [channel.id, channel]))

  const columns: Array<StandardColumn<ChannelTableRow>> = [
    { id: 'name', header: copy.channelName, type: 'readonly', truncate: true, read: (row) => row.name },
    { id: 'assortment', header: copy.channelAssortment, type: 'readonly', truncate: true, read: (row) => row.assortment },
    { id: 'mode', header: copy.channelMode, type: 'readonly', truncate: true, read: (row) => row.mode },
    { id: 'published', header: copy.channelPublished, type: 'readonly', truncate: true, read: (row) => row.published },
    { id: 'incomplete', header: copy.channelIncomplete, type: 'readonly', truncate: true, read: (row) => row.incomplete },
    { id: 'removed', header: copy.channelRemoved, type: 'readonly', truncate: true, read: (row) => row.removed },
  ]

  if (listed.isError) {
    return <StateNote tone="error" title={copy.channelListFailed} />
  }

  return (
    <div className="channels-table" data-testid="channels-table">
      <StandardEditableTable
        testId="channels-table-chrome"
        columns={columns}
        rows={rows}
        editable={false}
        loading={listed.isPending}
        emptyLabel={copy.channelsEmpty}
        filterValue={filter}
        onFilterChange={setFilter}
        rowFilterText={(row) => `${row.name} ${row.assortment} ${row.mode}`}
        activeRowId={activeRowId}
        onActivateRow={(row) => onActivateRow(byId.current.get(row.id) ?? null)}
        onNewRow={onNewRow}
        newRowLabel={copy.createChannel}
        getRowTestId={() => 'channel-row'}
        getRowKeyAttr={(row) => row.id}
        menuContext={() => 'channel'}
        getMenuTarget={(row) => ({
          channelId: row?.id,
          channelName: row?.name,
        })}
      />
    </div>
  )
}

function countCell(
  page: ChannelStatusCounts | undefined,
  pending: boolean | undefined,
  failed: boolean | undefined,
  key: keyof ChannelStatusCounts,
) {
  if (failed) return '—'
  if (pending || !page) return ''
  return formatCount(page[key])
}
