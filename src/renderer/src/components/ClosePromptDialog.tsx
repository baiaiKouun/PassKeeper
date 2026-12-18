import { useEffect, useId, useState } from 'react'
import { Dialog } from 'radix-ui'

interface ClosePromptDialogProps {
  open: boolean
  onCancel: () => void
  onQuit: (dontAsk: boolean) => void
  onHideToTray: (dontAsk: boolean) => void
}

export function ClosePromptDialog({
  open,
  onCancel,
  onQuit,
  onHideToTray
}: ClosePromptDialogProps) {
  const [dontAsk, setDontAsk] = useState(false)
  const rememberId = useId()

  useEffect(() => {
    if (open) setDontAsk(false)
  }, [open])

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onCancel() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="pk-dialog-overlay" />
        <Dialog.Content className="pk-dialog pk-confirm-dialog" aria-describedby={undefined}>
          <div className="pk-dialog-head">
            <Dialog.Title className="pk-dialog-title">关闭密码存储器？</Dialog.Title>
          </div>
          <Dialog.Description className="pk-confirm-text">
            隐藏到托盘后应用会在后台继续运行；直接关闭将退出程序。
          </Dialog.Description>
          <div className="pk-dialog-footer">
            <label className="pk-check pk-close-remember" htmlFor={rememberId}>
              <input
                id={rememberId}
                type="checkbox"
                checked={dontAsk}
                onChange={(event) => setDontAsk(event.target.checked)}
              />
              <span>不再询问</span>
            </label>
            <div className="pk-dialog-actions">
              <button
                type="button"
                className="pk-btn pk-btn-ghost"
                onClick={() => onQuit(dontAsk)}
              >
                直接关闭
              </button>
              <button
                type="button"
                className="pk-btn pk-btn-primary"
                onClick={() => onHideToTray(dontAsk)}
              >
                隐藏到托盘
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
