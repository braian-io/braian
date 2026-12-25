import { Button } from './components/ui/button'
import { StruckValue } from './diff-grid'
import { formatCount } from './format'
import { copy } from './i18n'
import type { UnmappedProposal } from './review-cells'

/** One change, or many. The count is the number of unsaved edits in this pane. */
export function unsavedChangeLabel(count: number): string {
  const shown = formatCount(count)
  return `${shown} ${count === 1 ? copy.unsavedChange : copy.unsavedChanges}`
}

function counted(count: number, one: string, many: string) {
  return count === 1 ? one : many.replace('{count}', formatCount(count))
}

/** Table proposal bar: unique rows and cell-level changes. */
export function tableProposalBarLabel(rows: number, changes: number): string {
  const rowLabel = counted(rows, copy.proposalTableOneRow, copy.proposalTableManyRows)
  const changeLabel = counted(changes, copy.proposalOneChange, copy.proposalManyChanges)
  return `${rowLabel} · ${changeLabel}`
}

/** Detail proposal bar: cell-level changes on the open object. */
export function detailProposalBarLabel(changes: number, typeSingular: string): string {
  const template = changes === 1 ? copy.proposalDetailOneChange : copy.proposalDetailManyChanges
  return template.replace('{count}', formatCount(changes)).replace('{type}', typeSingular)
}

const UNMAPPED_LABEL = {
  create: copy.unmappedDraftCreate,
  delete: copy.unmappedDraftDelete,
  model: copy.unmappedDraftModel,
} as const

/**
 * A create, delete, or model draft has no ordinary object cell after the agent
 * panel cards were removed. Keep a visible path into the proposal review.
 */
export function UnmappedDraftLinks({ proposals }: { proposals: UnmappedProposal[] }) {
  if (proposals.length === 0) return null
  return (
    <div className="draft-unmapped" data-testid="unmapped-proposals">
      {proposals.map((proposal) => (
        <span key={proposal.proposalId} className="draft-unmapped-row">
          <span>{UNMAPPED_LABEL[proposal.reason]}</span>
          <Button
            type="button"
            variant="ghost"
            data-testid={`review-unmapped-${proposal.proposalId}`}
            onClick={() => window.dispatchEvent(new CustomEvent('braian-open-proposal', {
              detail: { proposalId: proposal.proposalId },
            }))}
          >
            {copy.reviewDraft}{proposal.title ? `: ${proposal.title}` : ''}
          </Button>
        </span>
      ))}
    </div>
  )
}

export function CellDiff({
  original,
  proposed,
  testId = 'cell-diff',
}: {
  original?: string
  proposed: string
  testId?: string
}) {
  if (original === undefined) return <>{proposed}</>
  return (
    <span data-testid={testId} data-draft="true">
      <StruckValue before={original} after={proposed} />
    </span>
  )
}

export function ObjectDraftBar({
  count,
  label,
  canSave,
  canDiscard,
  saveReason,
  discardReason,
  saveError = '',
  pending,
  onSave,
  onDiscard,
}: {
  count: number
  label?: string
  canSave: boolean
  canDiscard: boolean
  saveReason: string
  discardReason: string
  saveError?: string
  pending?: boolean
  onSave: () => void
  onDiscard: () => void
}) {
  if (count <= 0 && !saveReason && !saveError) return null
  return (
    <div className="draft-bar" data-testid="object-draft-bar" role="status">
      <span>{label ?? unsavedChangeLabel(count)}</span>
      {saveReason ? <span className="error" data-testid="review-blocked">{saveReason}</span> : null}
      {saveError ? (
        <span className="error" role="alert" data-testid="draft-save-error" title={saveError}>
          {saveError}
        </span>
      ) : null}
      <Button
        type="button"
        variant="danger"
        data-testid="discard-draft"
        disabled={!canDiscard || pending}
        title={discardReason || undefined}
        onClick={onDiscard}
      >
        {copy.discard}
      </Button>
      <Button
        type="button"
        variant="primary"
        data-testid="review-and-save"
        disabled={!canSave || pending}
        title={saveReason || undefined}
        onClick={onSave}
      >
        {pending ? copy.saving : copy.reviewAndSave}
      </Button>
    </div>
  )
}
