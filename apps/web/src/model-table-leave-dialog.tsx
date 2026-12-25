import { useEffect, useState } from 'react'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { copy } from './i18n'
import {
  cancelModelTableLeave,
  confirmModelTableLeaveDiscard,
  confirmModelTableLeaveReview,
  modelTableLeaveRequest,
  subscribeModelTableDraft,
} from './model-table-draft'

function leaveErrorText(reason: unknown) {
  if (reason instanceof Error && reason.message.trim()) return reason.message
  return copy.discardDraftFailed
}

export function ModelTableLeaveDialog() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => subscribeModelTableDraft(() => {
    const next = modelTableLeaveRequest() != null
    setOpen(next)
    if (!next) setError('')
  }), [])

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) cancelModelTableLeave() }}>
      <DialogContent className="model-table-leave" data-testid="model-table-leave-dialog">
        <DialogTitle>{copy.unsavedTableTitle}</DialogTitle>
        <DialogDescription>{copy.unsavedTableDescription}</DialogDescription>
        {error ? (
          <p className="error" role="alert" data-testid="model-table-leave-error">{error}</p>
        ) : null}
        <div className="dialog-actions">
          <Button
            type="button"
            variant="default"
            data-testid="model-table-leave-discard"
            disabled={busy}
            autoFocus
            onClick={() => {
              setBusy(true)
              setError('')
              void confirmModelTableLeaveDiscard()
                .catch((reason: unknown) => {
                  setError(leaveErrorText(reason))
                })
                .finally(() => {
                  setBusy(false)
                  setOpen(modelTableLeaveRequest() != null)
                })
            }}
          >
            {copy.discard}
          </Button>
          <Button
            type="button"
            variant="primary"
            data-testid="model-table-leave-review"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void confirmModelTableLeaveReview()
                .finally(() => {
                  setBusy(false)
                  setOpen(modelTableLeaveRequest() != null)
                })
            }}
          >
            {copy.reviewAndSave}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}