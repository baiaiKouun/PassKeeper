import { useEffect, useState } from 'react'
import { Dialog } from 'radix-ui'
import Cropper, { type Area } from 'react-easy-crop'
import 'react-easy-crop/react-easy-crop.css'
import { X } from 'lucide-react'
import { cropToIconDataUrl } from '../lib/crop'

interface CropDialogProps {
  open: boolean
  imageSrc: string | null
  onCancel: () => void
  onConfirm: (dataUrl: string) => void
}

export function CropDialog({ open, imageSrc, onCancel, onConfirm }: CropDialogProps) {
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [pixels, setPixels] = useState<Area | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setCrop({ x: 0, y: 0 })
      setZoom(1)
      setPixels(null)
      setBusy(false)
      setError(null)
    }
  }, [open, imageSrc])

  const handleConfirm = async () => {
    if (!imageSrc || !pixels || busy) return
    setBusy(true)
    setError(null)
    try {
      const dataUrl = await cropToIconDataUrl(imageSrc, pixels)
      onConfirm(dataUrl)
    } catch {
      setError('处理图片失败，请换一张图片重试。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open={open && imageSrc !== null}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="pk-dialog-overlay pk-crop-overlay" />
        <Dialog.Content className="pk-dialog pk-crop-dialog" aria-describedby={undefined}>
          <div className="pk-dialog-head">
            <Dialog.Title className="pk-dialog-title">裁切图标</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="pk-icon-btn" aria-label="关闭">
                <X size={17} strokeWidth={1.9} />
              </button>
            </Dialog.Close>
          </div>

          <div className="pk-crop-stage">
            {imageSrc ? (
              <Cropper
                image={imageSrc}
                crop={crop}
                zoom={zoom}
                aspect={1}
                minZoom={1}
                maxZoom={3}
                cropShape="rect"
                showGrid={false}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={(_area, areaPixels) => setPixels(areaPixels)}
              />
            ) : null}
          </div>

          <div className="pk-crop-controls">
            <span className="pk-crop-label" aria-hidden="true">
              缩放
            </span>
            <input
              className="pk-range"
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              aria-label="缩放图标"
              onChange={(event) => setZoom(Number(event.target.value))}
            />
          </div>

          {error ? (
            <p className="pk-form-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="pk-dialog-actions">
            <Dialog.Close asChild>
              <button type="button" className="pk-btn pk-btn-ghost" disabled={busy}>
                取消
              </button>
            </Dialog.Close>
            <button
              type="button"
              className="pk-btn pk-btn-primary"
              disabled={busy || !pixels}
              onClick={handleConfirm}
            >
              {busy ? '处理中…' : '确定'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
