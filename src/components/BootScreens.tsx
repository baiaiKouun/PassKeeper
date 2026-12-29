import { PasswordInput } from './PasswordInput'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FolderOpen, RefreshCw, ShieldAlert, TriangleAlert } from 'lucide-react'
import type { VaultErrorCode } from '../shared/contracts'
import { BrandMark } from './BrandMark'

export function LoadingScreen() {
  return (
    <div className="pk-boot">
      <div className="pk-boot-card pk-boot-loading" role="status" aria-live="polite">
        <div className="pk-boot-mark">
          <BrandMark size={24} />
        </div>
        <p className="pk-boot-sub">正在打开…</p>
      </div>
    </div>
  )
}

interface UnlockScreenProps {
  onUnlock: (password: string) => Promise<{ ok: boolean; error?: string }>
}

export function UnlockScreen({ onUnlock }: UnlockScreenProps) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (!password) {
      setError('请输入登录密码')
      return
    }
    setBusy(true)
    setError(null)
    const result = await onUnlock(password)
    setBusy(false)
    if (!result.ok) {
      if (result.error === 'WRONG_PASSWORD') {
        setError('登录密码错误，请重试')
      } else if (result.error === 'CORRUPT' || result.error === 'vault-corrupt') {
        setError('密码库文件可能已损坏，请检查数据文件夹中的 vault.pkv')
      } else if (result.error === 'vault-read-failed') {
        setError('无法读取密码库，请检查文件权限')
      } else {
        setError('无法打开密码库，请重试')
      }
      setPassword('')
      inputRef.current?.focus()
    }
  }

  return (
    <div className="pk-boot">
      <form className="pk-boot-card pk-unlock-card" onSubmit={submit}>
        <div className="pk-boot-mark">
          <BrandMark size={24} />
        </div>
        <h1 className="pk-boot-title">PassKeeper</h1>

        <div className="pk-password-wrap pk-unlock-input">
          <PasswordInput
            toggleTabIndex={-1}
            ref={inputRef}
            className="pk-input pk-input-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="登录密码"
            aria-label="登录密码"
            autoComplete="current-password"
            disabled={busy}
          />
        </div>

        {error ? (
          <p className="pk-boot-error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="pk-btn pk-btn-primary pk-unlock-submit" disabled={busy}>
          {busy ? '正在打开…' : '打开'}
        </button>
      </form>
    </div>
  )
}

interface ErrorScreenProps {
  error: VaultErrorCode | string
  onOpenFolder: () => void
  onQuit: () => void
  onRetry?: () => void
}

const ERROR_COPY: Record<string, { title: string; body: string }> = {
  'vault-corrupt': {
    title: '密码库文件损坏',
    body: '密码库文件无法读取或已损坏。请检查数据文件夹中的 vault.pkv 是否完整'
  },
  'vault-read-failed': {
    title: '无法读取密码库',
    body: '读取密码库文件失败。请检查数据文件夹的访问权限或磁盘状态，然后重试'
  },
  'dpapi-failed': {
    title: '无法打开密码库',
    body: '请在原设备上使用原 Windows 账户打开密码库。如需迁移数据，请先在原设备上设置登录密码。'
  }
}

export function ErrorScreen({ error, onOpenFolder, onQuit, onRetry }: ErrorScreenProps) {
  const copy = ERROR_COPY[error] ?? {
    title: '无法打开密码库',
    body: '密码库未能正常打开。请在数据文件夹中检查文件后重试'
  }
  const Icon = error === 'dpapi-failed' ? ShieldAlert : TriangleAlert

  return (
    <div className="pk-boot">
      <div className="pk-boot-card pk-error-card" role="alert">
        <div className="pk-boot-mark pk-boot-mark-warn">
          <Icon size={22} strokeWidth={1.8} />
        </div>
        <h1 className="pk-boot-title">{copy.title}</h1>
        <p className="pk-error-text">{copy.body}</p>
        <div className="pk-error-actions">
          {onRetry ? (
            <button type="button" className="pk-btn pk-btn-soft" onClick={onRetry}>
              <RefreshCw size={15} strokeWidth={1.8} aria-hidden="true" />
              重试
            </button>
          ) : null}
          <button type="button" className="pk-btn pk-btn-soft" onClick={onOpenFolder}>
            <FolderOpen size={15} strokeWidth={1.8} aria-hidden="true" />
            打开数据文件夹
          </button>
          <button type="button" className="pk-btn pk-btn-ghost" onClick={onQuit}>
            退出
          </button>
        </div>
      </div>
    </div>
  )
}
