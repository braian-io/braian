import { useEffect, useState } from 'react'
import { ApiError, api, jsonRecord } from './api'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Checkbox } from './components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { readConfigDocuments } from './config-drop'
import { copy } from './i18n'

type PlanAction = 'create' | 'update' | 'rename' | 'delete'
type PlanKind = 'language' | 'attribute' | 'type' | 'structure' | 'group' | 'class' | 'value_list' | 'unit_family' | 'catalog'
type PlanAffected = {
  objects?: number
  values?: number
  links?: number
  selections?: number
}
type PlanStep = {
  action: PlanAction
  kind: PlanKind
  key: string
  renamedFrom?: string | null
  fields?: string[]
  destructive?: boolean
  blocked?: boolean
  affected?: PlanAffected
}
type Plan = { steps?: PlanStep[] }

const KIND_ORDER: PlanKind[] = [
  'language',
  'attribute',
  'type',
  'structure',
  'group',
  'class',
  'value_list',
  'unit_family',
  'catalog',
]

const GROUP_IDS = ['model', 'value_list', 'unit_family', 'catalog'] as const

function groupLabel(id: (typeof GROUP_IDS)[number]): string {
  if (id === 'model') return copy.configGroupModel
  if (id === 'value_list') return copy.valueLists
  if (id === 'unit_family') return copy.unitFamilies
  return copy.catalogs
}

function actionLabel(action: PlanAction): string {
  if (action === 'create') return copy.actionCreate
  if (action === 'update') return copy.actionUpdate
  if (action === 'rename') return copy.rename
  return copy.delete
}

function groupOf(kind: PlanKind) {
  if (kind === 'value_list' || kind === 'unit_family') return kind
  if (kind === 'catalog') return kind
  return 'model'
}

function count(value: number | undefined, singular: string, plural: string) {
  const number = Number(value ?? 0)
  if (number === 0) return undefined
  return `${number} ${number === 1 ? singular : plural}`
}

function affectedText(affected: PlanAffected | undefined): string {
  return [
    count(affected?.objects, copy.countObject, copy.countObjects),
    count(affected?.values, copy.countValue, copy.countValues),
    count(affected?.links, copy.countLink, copy.countLinks),
    count(affected?.selections, copy.countSelection, copy.countSelections),
  ]
    .filter((part): part is string => Boolean(part))
    .join(', ')
}

function stepsOf(value: unknown): PlanStep[] {
  const steps = jsonRecord(value)?.steps
  return Array.isArray(steps) ? (steps as PlanStep[]) : []
}

function ordered(steps: PlanStep[], group: string): PlanStep[] {
  return steps
    .filter((step) => groupOf(step.kind) === group)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
}

export function ConfigApplyDialog({
  open,
  files,
  onClose,
  onOpenInReview,
}: {
  open: boolean
  files: File[]
  onClose: () => void
  onOpenInReview: (proposalId: string) => void
}) {
  const [documents, setDocuments] = useState<unknown[]>([])
  const [steps, setSteps] = useState<PlanStep[]>([])
  const [planning, setPlanning] = useState(true)
  const [allowDestructive, setAllowDestructive] = useState(false)
  const [proposalId, setProposalId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) {
      setPlanning(true)
      return
    }
    let cancelled = false
    setDocuments([])
    setSteps([])
    setPlanning(true)
    setAllowDestructive(false)
    setProposalId('')
    setBusy(false)
    setError('')
    void (async () => {
      try {
        const next = await readConfigDocuments(files)
        const plan = await api.post('/v1/config/plan', { body: next })
        if (cancelled) return
        setDocuments(next)
        setSteps(stepsOf(plan))
      } catch (reason: unknown) {
        if (!cancelled) {
          setError(reason instanceof ApiError ? reason.message : copy.configPlanFailed)
        }
      } finally {
        if (!cancelled) setPlanning(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, files])

  const blocked = steps.filter((step) => step.blocked)
  const noChanges = !planning && !error && steps.length === 0
  const canCreate = !busy && !planning && !error && steps.length > 0 && (blocked.length === 0 || allowDestructive)

  const createProposal = () => {
    if (!canCreate || noChanges) return
    setBusy(true)
    setError('')
    void (async () => {
      try {
        const body = allowDestructive ? { documents, allowDestructive: true } : documents
        const result = await api.post('/v1/config/apply', { body })
        const id = String(jsonRecord(result)?.proposal_id ?? '')
        if (!id) throw new Error(copy.configProposalMissing)
        setProposalId(id)
      } catch (reason: unknown) {
        setError(reason instanceof ApiError ? reason.message : copy.configProposalFailed)
      } finally {
        setBusy(false)
      }
    })()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent data-testid="config-apply-dialog">
        <DialogTitle>{copy.applyConfiguration}</DialogTitle>
        <DialogDescription>
          {copy.applyConfigurationHint}
        </DialogDescription>
        <div>
          <span className="muted">{copy.files}</span>
          <ul className="proposal-tree" data-testid="config-apply-files">
            {files.map((file) => (
              <li key={`${file.name}:${file.size}`}>{file.name}</li>
            ))}
          </ul>
        </div>
        {planning ? <p className="hint" data-testid="config-apply-planning">{copy.planning}</p> : null}
        {error ? <p className="error" role="alert" data-testid="config-apply-error">{error}</p> : null}
        {noChanges ? <p data-testid="config-apply-no-changes">{copy.noChanges}</p> : null}
        {!planning && !error && !noChanges
          ? GROUP_IDS.map((groupId) => {
              const groupSteps = ordered(steps, groupId)
              if (groupSteps.length === 0) return null
              return (
                <section key={groupId} data-testid={`config-plan-${groupId}`}>
                  <h3>{groupLabel(groupId)}</h3>
                  <ul className="proposal-tree">
                    {groupSteps.map((step) => {
                      const counts = affectedText(step.affected)
                      return (
                        <li
                          key={`${step.kind}:${step.action}:${step.key}`}
                          className="model-row"
                          data-testid="config-plan-step"
                          data-action={step.action}
                          data-kind={step.kind}
                        >
                          <Badge>{actionLabel(step.action)}</Badge>
                          <span>
                            {step.action === 'rename' && step.renamedFrom
                              ? `${step.renamedFrom} -> ${step.key}`
                              : step.key}
                          </span>
                          {step.fields && step.fields.length > 0 ? (
                            <span className="muted">({step.fields.join(', ')})</span>
                          ) : null}
                          {step.blocked ? (
                            <>
                              <Badge data-testid="config-step-blocked">{copy.blocked}</Badge>
                              <span className="muted">{counts ? copy.deletesCounts.replace('{counts}', counts) : copy.deletesData}</span>
                            </>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })
          : null}
        {!proposalId && blocked.length > 0 ? (
          <label className="check-row">
            <Checkbox
              data-testid="config-apply-allow"
              checked={allowDestructive}
              onCheckedChange={(value) => setAllowDestructive(value === true)}
              aria-label={copy.allowDestructive}
            />
            <span>{copy.allowDestructive}</span>
          </label>
        ) : null}
        {proposalId ? (
          <div className="dialog-actions" data-testid="config-apply-created">
            <p>{copy.proposalCreated}</p>
            <Button variant="ghost" onClick={onClose}>{copy.close}</Button>
            <Button variant="primary" data-testid="config-apply-open-review" onClick={() => onOpenInReview(proposalId)}>
              {copy.openInReview}
            </Button>
          </div>
        ) : (
          <div className="dialog-actions">
            {noChanges ? (
              <Button variant="ghost" onClick={onClose}>{copy.close}</Button>
            ) : (
              <>
                <Button variant="ghost" onClick={onClose}>{copy.cancel}</Button>
                <Button
                  variant="primary"
                  data-testid="config-apply-create"
                  disabled={!canCreate || planning}
                  onClick={createProposal}
                >
                  {copy.createProposal}
                </Button>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
