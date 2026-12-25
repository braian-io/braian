import { useQuery } from '@tanstack/react-query'
import { objectChannels } from './channels-api'
import { exceptionStatus, formatMissing, objectChannelApplies } from './channels-model'
import { requestOpenChannelsTable } from './channels-runs'
import { copy } from './i18n'
import { StateNote } from './states'

export function ObjectChannelsSection({ objectId }: { objectId: string }) {
  const listed = useQuery({
    queryKey: ['object-channels', objectId],
    queryFn: () => objectChannels(objectId),
    enabled: objectId.length > 0,
  })
  if (listed.isPending) return null
  if (listed.isError) {
    return (
      <section className="field-card" data-testid="object-channels">
        <h3>{copy.channels}</h3>
        <StateNote tone="error" title={copy.channelListFailed} />
      </section>
    )
  }
  const rows = (listed.data ?? []).filter(objectChannelApplies)
  if (rows.length === 0) return null
  return (
    <section className="field-card" data-testid="object-channels">
      <h3>{copy.channels}</h3>
      <ul className="object-channel-list">
        {rows.map((row) => {
          const exception = exceptionStatus(row.status, row.stale)
          const label = exception === 'stale'
            ? copy.channelStale
            : exception === 'removed'
              ? copy.channelRemoved
              : exception === 'incomplete'
                ? copy.channelIncomplete
                : copy.channelPublished
          return (
            <li key={row.channelId} data-testid="object-channel-row" data-status={row.status} data-stale={row.stale ? 'true' : 'false'}>
              <button
                type="button"
                className="object-channel-open"
                data-testid="object-channel-open"
                onClick={() => requestOpenChannelsTable({ channelId: row.channelId })}
              >
                {row.name || row.key}
              </button>
              {exception ? (
                <span className="channel-exception" data-testid={`object-channel-${exception}`}>{label}</span>
              ) : (
                <span>{label}</span>
              )}
              {row.missing.length > 0 ? (
                <span data-testid="object-channel-missing">{row.missing.map(formatMissing).filter(Boolean).join(', ')}</span>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
