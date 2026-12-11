import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { copy } from './i18n'

export function bulkWriteImpact(field: string, count: number) {
  return `This changes ${field} on ${count} objects`
}

export function BulkWriteConfirm({
  open,
  field,
  count,
  impact,
  title,
  onCancel,
  onConfirm,
  confirmLabel,
}: {
  open: boolean
  field: string
  count: number
  /** Replaces the default impact sentence. Plain confirm; the caller does not ask the user to type. */
  impact?: string
  title?: string
  confirmLabel?: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel() }}>
      <DialogContent data-testid="bulk-write-confirm">
        <DialogTitle>{title ?? copy.bulkWrite}</DialogTitle>
        <DialogDescription data-testid="bulk-write-impact">
          {impact ?? bulkWriteImpact(field, count)}
        </DialogDescription>
        <div className="dialog-actions">
          <Button type="button" variant="ghost" onClick={onCancel}>{copy.cancel}</Button>
          <Button type="button" variant="primary" data-testid="bulk-write-confirm-button" onClick={onConfirm}>
            {confirmLabel ?? copy.save}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
