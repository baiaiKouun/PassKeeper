import { Dialog } from 'radix-ui'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'

interface DialogFrameProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  busy?: boolean
  className?: string
  overlayClassName?: string
  showClose?: boolean
}

export function DialogFrame({
  open,
  title,
  onClose,
  children,
  busy = false,
  className = 'pk-dialog-form',
  overlayClassName = '',
  showClose = true
}: DialogFrameProps) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={'pk-dialog-overlay ' + overlayClassName} />
        <Dialog.Content className={'pk-dialog ' + className} aria-describedby={undefined}>
          <div className="pk-dialog-head">
            <Dialog.Title className="pk-dialog-title">{title}</Dialog.Title>
            {showClose && (
              <Dialog.Close asChild>
                <button type="button" className="pk-icon-btn" aria-label="关闭" disabled={busy}>
                  <X size={17} strokeWidth={1.9} />
                </button>
              </Dialog.Close>
            )}
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

interface DialogActionsProps {
  busy: boolean
  label: string
  busyLabel?: string
  cancelLabel?: string
  danger?: boolean
  disabled?: boolean
  onConfirm?: () => void
  children?: ReactNode
}

export function DialogActions({
  busy,
  label,
  busyLabel = '处理中…',
  cancelLabel = '取消',
  danger = false,
  disabled = false,
  onConfirm,
  children
}: DialogActionsProps) {
  return (
    <footer className="pk-dialog-actions">
      {children}
      <Dialog.Close asChild>
        <button type="button" className="pk-btn pk-btn-ghost" disabled={busy}>
          {cancelLabel}
        </button>
      </Dialog.Close>
      <button
        type={onConfirm ? 'button' : 'submit'}
        className={danger ? 'pk-btn pk-btn-danger' : 'pk-btn pk-btn-primary'}
        disabled={busy || disabled}
        onClick={onConfirm}
      >
        {busy ? busyLabel : label}
      </button>
    </footer>
  )
}
