import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent
} from 'react'
import { Dialog } from 'radix-ui'
import { Eye, EyeOff, ImagePlus, LockKeyhole, NotepadText, UserRound, X } from 'lucide-react'
import {
  isValidIconDataUrl,
  type VaultItemFull,
  type VaultItemInput
} from '../../../shared/contracts'
const CropDialog = lazy(() => import('./CropDialog').then((m) => ({ default: m.CropDialog })))

interface AddDialogProps {
  open: boolean
  initial: VaultItemFull | null
  onOpenChange: (open: boolean) => void
  onSave: (input: VaultItemInput) => Promise<boolean>
}

const MAX_SOURCE_BYTES = 5 * 1024 * 1024
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp']

export function AddDialog({ open, initial, onOpenChange, onSave }: AddDialogProps) {
  const [title, setTitle] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)
  const [submitted, setSubmitted] = useState(false)
  const usernameRef = useRef<HTMLInputElement>(null)
  const [notes, setNotes] = useState('')
  const [icon, setIcon] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cropSource, setCropSource] = useState<string | null>(null)
  const [fileInputKey, setFileInputKey] = useState(0)

  useEffect(() => {
    if (!open) {
      setCropSource(null)
      return
    }
    setTitle(initial?.title ?? '')
    setUsername(initial?.username ?? '')
    setPassword(initial?.password ?? '')
    setNotes(initial?.notes ?? '')
    setIcon(initial?.icon ?? null)
    setShowPassword(false)
    setSaving(false)
    setSubmitted(false)
    setError(null)
    setCropSource(null)
    setFileInputKey((value) => value + 1)
  }, [open, initial])

  useEffect(() => {
    if (cropSource) return () => URL.revokeObjectURL(cropSource)
  }, [cropSource])

  const isEdit = initial !== null
  const titleMissing = submitted && !title.trim()
  const usernameMissing = submitted && !username.trim()

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('仅支持 PNG、JPEG 或 WebP 图片，不使用 SVG')
      return
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setError('图片不能超过 5MB')
      return
    }
    setError(null)
    setCropSource(URL.createObjectURL(file))
  }

  const handleCropConfirm = useCallback((dataUrl: string) => {
    if (!isValidIconDataUrl(dataUrl)) {
      setCropSource(null)
      setError('处理后的图标超出大小限制，请换一张更简单的图片')
      return
    }
    setIcon(dataUrl)
    setCropSource(null)
    setError(null)
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return
    const trimmedTitle = title.trim()
    const trimmedUsername = username.trim()
    setSubmitted(true)
    setError(null)
    if (!trimmedTitle || !trimmedUsername) {
      const field = trimmedTitle ? usernameRef : titleRef
      field.current?.focus()
      return
    }
    setSaving(true)
    const success = await onSave({
      title: trimmedTitle,
      username: trimmedUsername,
      password,
      url: initial?.url ?? '',
      notes,
      icon
    })
    setSaving(false)
    if (success) {
      onOpenChange(false)
    }
  }

  return (
    <>
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (!saving) onOpenChange(next)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="pk-dialog-overlay" />
          <Dialog.Content className="pk-dialog pk-dialog-form" aria-describedby={undefined}>
            <div className="pk-dialog-head">
              <Dialog.Title className="pk-dialog-title">
                {isEdit ? '编辑密码' : '新增密码'}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="pk-icon-btn" aria-label="关闭">
                  <X size={17} strokeWidth={1.9} />
                </button>
              </Dialog.Close>
            </div>

            <form className="pk-form" noValidate onSubmit={handleSubmit}>
              <div className="pk-form-icon-row">
                <button
                  type="button"
                  className={`pk-icon-preview ${icon ? 'has-icon' : ''}`}
                  aria-label={icon ? '更换图标' : '选择图标'}
                  onClick={() => document.getElementById(`pk-icon-input-${fileInputKey}`)?.click()}
                >
                  {icon ? (
                    <img src={icon} alt="" draggable={false} />
                  ) : (
                    <ImagePlus size={23} strokeWidth={1.7} />
                  )}
                </button>

                <input
                  key={fileInputKey}
                  id={`pk-icon-input-${fileInputKey}`}
                  type="file"
                  className="pk-sr-only"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFile}
                  tabIndex={-1}
                  aria-hidden="true"
                />
                <div className="pk-field">
                  <label htmlFor="pk-add-title">名称</label>
                  <input
                    id="pk-add-title"
                    ref={titleRef}
                    className="pk-input"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    autoFocus
                    maxLength={120}
                    required
                    aria-invalid={titleMissing}
                    aria-describedby={titleMissing ? 'pk-add-title-error' : undefined}
                  />
                  {titleMissing && (
                    <p id="pk-add-title-error" className="pk-form-error" role="alert">
                      请输入名称
                    </p>
                  )}
                </div>
              </div>
              <div className="pk-input pk-credentials">
                <div className="pk-entry-row">
                  <UserRound size={18} strokeWidth={1.7} aria-hidden="true" />
                  <input
                    id="pk-add-username"
                    ref={usernameRef}
                    aria-label="账号"
                    placeholder="账号"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={200}
                    required
                    aria-invalid={usernameMissing}
                    aria-describedby={usernameMissing ? 'pk-add-username-error' : undefined}
                  />
                </div>
                <div className="pk-entry-row">
                  <LockKeyhole size={18} strokeWidth={1.7} aria-hidden="true" />
                  <input
                    id="pk-add-password"
                    aria-label="密码（可选）"
                    placeholder="密码（可选）"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    spellCheck={false}
                    maxLength={1024}
                  />
                  <button
                    type="button"
                    className="pk-input-eye"
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? (
                      <EyeOff size={17} strokeWidth={1.8} />
                    ) : (
                      <Eye size={17} strokeWidth={1.8} />
                    )}
                  </button>
                </div>
              </div>

              {usernameMissing && (
                <p id="pk-add-username-error" className="pk-form-error" role="alert">
                  请输入账号
                </p>
              )}
              <div className="pk-entry-notes">
                <NotepadText size={18} strokeWidth={1.7} aria-hidden="true" />
                <textarea
                  id="pk-add-notes"
                  aria-label="备注"
                  placeholder="备注"
                  className="pk-input pk-textarea"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  spellCheck={false}
                  maxLength={2000}
                  rows={4}
                />
              </div>

              {error ? (
                <p className="pk-form-error" role="alert">
                  {error}
                </p>
              ) : null}

              <div className="pk-dialog-actions">
                <Dialog.Close asChild>
                  <button type="button" className="pk-btn pk-btn-ghost" disabled={saving}>
                    取消
                  </button>
                </Dialog.Close>
                <button type="submit" className="pk-btn pk-btn-primary" disabled={saving}>
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {cropSource && (
        <Suspense fallback={null}>
          {' '}
          <CropDialog
            open
            imageSrc={cropSource}
            onCancel={() => setCropSource(null)}
            onConfirm={handleCropConfirm}
          />
        </Suspense>
      )}
    </>
  )
}
