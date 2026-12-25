import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { agentLiveConnected, agentListPollMs, subscribeAgentLiveConnected } from './agent-poll'
import { agentRunSearchHaystack, agentStatusLabel, agentStatusTone, listAgentRuns, requestOpenAgent, sortAgentRuns, type AgentRunSummary } from './agent-runs'
import { MetaChip } from './chips'
import { formatTimestamp } from './format'
import { copy } from './i18n'
import { StandardEditableTable, type StandardColumn } from './standard-editable-table'

type AgentTableRow = {
  id: string
  name: string
  status: string
  proposals: string
  updated: string
  run: AgentRunSummary
}

function agentTableStatus(status: string, label: string) {
  if (status === 'waiting' || status === 'failed') {
    return <MetaChip tone={agentStatusTone(status)}>{label}</MetaChip>
  }
  return label
}

export function AgentsTable() {
  const [filter, setFilter] = useState('')
  const [clock, setClock] = useState(0)
  useEffect(() => {
    setClock(1)
  }, [])
  const live = useSyncExternalStore(subscribeAgentLiveConnected, agentLiveConnected, () => true)
  const list = useQuery({
    queryKey: ['agent-runs'],
    queryFn: listAgentRuns,
    refetchInterval: (query) => agentListPollMs(query.state.data, undefined, live),
    refetchIntervalInBackground: false,
  })
  const rows: AgentTableRow[] = sortAgentRuns(list.data ?? []).map((run) => ({
    id: run.id,
    name: run.title,
    status: agentStatusLabel(run.status),
    proposals: String(run.proposal_count ?? 0),
    updated: clock ? formatTimestamp(run.updated_at) : '',
    run,
  }))
  const columns: Array<StandardColumn<AgentTableRow>> = [
    {
      id: 'name',
      header: copy.agentColumnName,
      type: 'readonly',
      read: (row) => row.name,
      title: (row) => row.name,
    },
    {
      id: 'status',
      header: copy.agentColumnStatus,
      type: 'readonly',
      width: 108,
      read: (row) => row.status,
      display: (row) => agentTableStatus(row.run.status, row.status),
    },
    { id: 'proposals', header: copy.agentColumnProposals, type: 'readonly', width: 88, read: (row) => row.proposals },
    { id: 'updated', header: copy.agentColumnUpdated, type: 'readonly', width: 148, read: (row) => row.updated },
  ]
  const error = list.isError ? (list.error instanceof Error ? list.error.message : copy.agentsEmpty) : ''
  useLayoutEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="agents-table"]')
    if (!root) return
    const pane = root.closest<HTMLElement>('.pane-body')
    if (pane) pane.scrollTop = 0
    root.querySelector<HTMLElement>('.standard-grid-head')?.scrollIntoView({ block: 'nearest', inline: 'start' })
  }, [list.isPending, list.data, filter])
  return (
    <StandardEditableTable
      testId="agents-table"
      columns={columns}
      rows={rows}
      editable={false}
      loading={list.isPending}
      emptyLabel={copy.agentsEmpty}
      filterValue={filter}
      onFilterChange={setFilter}
      rowFilterText={(row) => agentRunSearchHaystack(row.run)}
      onActivateRow={(row) => requestOpenAgent(row.run)}
      getRowTestId={() => 'agent-table-row'}
      belowBar={error ? <p className="error" role="alert" data-testid="agents-table-error">{error}</p> : null}
    />
  )
}
