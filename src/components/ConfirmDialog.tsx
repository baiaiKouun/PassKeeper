import { DialogFrame, DialogActions } from './DialogFrame'
import { Dialog } from 'radix-ui'

interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = '取消',
  danger = false,
  busy = false,
  onOpenChange,
  onConfirm
}: ConfirmDialogProps) {
  return (
    <DialogFrame
      open={open}
      busy={busy}
      onClose={() => onOpenChange(false)}
      className="pk-confirm-dialog"
      title={title}
    >
      <Dialog.Description className="pk-confirm-text">{description}</Dialog.Description>
      <DialogActions
        busy={busy}
        label={confirmLabel}
        cancelLabel={cancelLabel}
        danger={danger}
        onConfirm={onConfirm}
      />
    </DialogFrame>
  )
}
