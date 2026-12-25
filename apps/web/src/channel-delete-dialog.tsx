import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { copy } from './i18n'

export function ChannelDeleteDialog({
  name,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  name: string | null
  busy: boolean
  error: string
  onClose: () => void
  onConfirm: () => void
}) {
  const open = Boolean(name)
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent data-testid="channel-delete-dialog">
        <DialogTitle>{copy.deleteChannel}</DialogTitle>
        <DialogDescription>
          {copy.deleteChannelConfirm.replace('{name}', name ?? '')}
        </DialogDescription>
        {error ? <p className="error" role="alert" data-testid="channel-delete-error">{error}</p> : null}
        <div className="row" style={{ justifyContent: 'flex-end', gap: '0.5rem' }}>
          <Button type="button" variant="default" disabled={busy} onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button
            type="button"
            variant="danger"
            data-testid="confirm-delete-channel"
            disabled={busy}
            onClick={onConfirm}
          >
            {copy.deleteChannel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
