import { Dialog } from 'radix-ui'
import { X } from 'lucide-react'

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
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="pk-dialog-overlay" />
        <Dialog.Content className="pk-dialog pk-confirm-dialog" aria-describedby={undefined}>
          <div className="pk-dialog-head">
            <Dialog.Title className="pk-dialog-title">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="pk-icon-btn" aria-label="关闭">
                <X size={17} strokeWidth={1.9} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="pk-confirm-text">{description}</Dialog.Description>
          <div className="pk-dialog-actions">
            <Dialog.Close asChild>
              <button type="button" className="pk-btn pk-btn-ghost" disabled={busy}>
                {cancelLabel}
              </button>
            </Dialog.Close>
            <button
              type="button"
              className={`pk-btn ${danger ? 'pk-btn-danger' : 'pk-btn-primary'}`}
              disabled={busy}
              onClick={onConfirm}
            >
              {busy ? '处理中…' : confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
