import { DialogFrame, DialogActions } from './DialogFrame'
import { PasswordInput } from './PasswordInput'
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
import { Globe, ImagePlus, LockKeyhole, NotepadText, UserRound } from 'lucide-react'
import { isValidIconDataUrl, type VaultItemFull, type VaultItemInput } from '../shared/contracts'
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
  const [url, setUrl] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)
  const [submitted, setSubmitted] = useState(false)
  const usernameRef = useRef<HTMLInputElement>(null)
  const [notes, setNotes] = useState('')
  const [icon, setIcon] = useState<string | null>(null)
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
    setUrl(initial?.url ?? '')
    setNotes(initial?.notes ?? '')
    setIcon(initial?.icon ?? null)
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
      setError('仅支持 PNG、JPEG 或 WebP 图片')
      return
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setError('图片大小不能超过 5 MB')
      return
    }
    setError(null)
    setCropSource(URL.createObjectURL(file))
  }

  const handleCropConfirm = useCallback((dataUrl: string) => {
    if (!isValidIconDataUrl(dataUrl)) {
      setCropSource(null)
      setError('图标过大，请重新选择')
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
    let website = url.trim()
    if (website && website !== initial?.url) {
      if (!website.includes('://')) website = `https://${website}`
      try {
        const parsed = new URL(website)
        if (
          parsed.protocol !== 'https:' ||
          parsed.username ||
          parsed.password ||
          website.length > 400
        )
          throw new Error()
      } catch {
        setError('请输入有效的 HTTPS 网址，例如 https://github.com')
        return
      }
    }
    setSaving(true)
    const success = await onSave({
      title: trimmedTitle,
      username: trimmedUsername,
      password,
      url: website,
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
      <DialogFrame
        open={open}
        busy={saving}
        onClose={() => onOpenChange(false)}
        title={isEdit ? '编辑密码' : '新增密码'}
      >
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
              <PasswordInput
                key={initial?.id}
                id="pk-add-password"
                aria-label="密码（可选）"
                placeholder="密码（可选）"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                maxLength={1024}
              />
            </div>
            <div className="pk-entry-row">
              <Globe size={18} strokeWidth={1.7} aria-hidden="true" />
              <input
                id="pk-add-url"
                aria-label="关联网址"
                placeholder="关联网址"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                maxLength={400}
              />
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

          <DialogActions busy={saving} label="保存" busyLabel="保存中…" />
        </form>
      </DialogFrame>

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
