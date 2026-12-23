import { useEffect, useId, useState, type FormEvent } from 'react'
import { Dialog } from 'radix-ui'
import {
  ChevronDown,
  Eye,
  EyeOff,
  FolderOpen,
  LayoutGrid,
  Monitor,
  Moon,
  Rows3,
  Sun,
  X
} from 'lucide-react'
import type {
  AppSettings,
  CloseAction,
  ThemeMode,
  VaultItemSummary,
  VaultMode
} from '../../../shared/contracts'
import { ConfirmDialog } from './ConfirmDialog'

interface SettingsPageProps {
  settings: AppSettings
  mode: VaultMode
  vaultPath: string
  version: string
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<boolean>
  onModeChanged: (mode: VaultMode, items?: VaultItemSummary[]) => void
  onModalChange: (open: boolean) => void
  onToast: (message: string) => void
}

type DialogKind = 'enable' | 'change' | 'disable' | null

function mapPasswordError(code?: string): string {
  switch (code) {
    case 'WRONG_PASSWORD':
      return '登录密码错误，请重试'
    case 'INVALID_PASSWORD':
      return '登录密码至少 8 个字符'
    case 'DPAPI_UNAVAILABLE':
      return '当前系统无法使用 Windows 账户保护'
    case 'SAVE_FAILED':
      return '保存失败，请检查磁盘空间或文件权限后重试'
    default:
      return '操作失败，请重试'
  }
}

interface MasterDialogProps {
  open: boolean
  variant: 'enable' | 'change'
  onOpenChange: (open: boolean) => void
  onSubmit: (values: { current?: string; next: string }) => Promise<{ ok: boolean; error?: string }>
}

function MasterPasswordDialog({ open, variant, onOpenChange, onSubmit }: MasterDialogProps) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNext, setShowNext] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [ack, setAck] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const currentId = useId()
  const nextId = useId()
  const confirmId = useId()
  const ackId = useId()

  useEffect(() => {
    if (open) {
      setCurrent('')
      setNext('')
      setConfirm('')
      setShowCurrent(false)
      setShowNext(false)
      setShowConfirm(false)
      setAck(false)
      setError(null)
      setBusy(false)
    }
  }, [open])

  const isEnable = variant === 'enable'

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (!isEnable && current.length === 0) {
      setError('请输入当前登录密码')
      return
    }
    if (next.length < 8) {
      setError('登录密码至少 8 个字符')
      return
    }
    if (next !== confirm) {
      setError('两次输入的新登录密码不一致')
      return
    }
    if (!ack) {
      setError('请先勾选我已知晓')
      return
    }
    setBusy(true)
    setError(null)
    const result = await onSubmit({ current: isEnable ? undefined : current, next })
    setBusy(false)
    if (result.ok) {
      onOpenChange(false)
    } else {
      setError(result.error ?? '操作失败，请重试')
      if (result.error?.includes('当前登录密码')) setCurrent('')
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="pk-dialog-overlay" />
        <Dialog.Content className="pk-dialog pk-dialog-form" aria-describedby={undefined}>
          <div className="pk-dialog-head">
            <Dialog.Title className="pk-dialog-title">
              {isEnable ? '设置登录密码' : '修改登录密码'}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="pk-icon-btn" aria-label="关闭">
                <X size={17} strokeWidth={1.9} />
              </button>
            </Dialog.Close>
          </div>

          <form className="pk-form" onSubmit={handleSubmit}>
            {isEnable ? <p className="pk-dialog-text">启用后，每次打开软件需要输入密码</p> : null}

            {!isEnable ? (
              <div className="pk-field">
                <label htmlFor={currentId}>当前登录密码</label>
                <div className="pk-password-wrap">
                  <input
                    id={currentId}
                    className="pk-input pk-input-password"
                    type={showCurrent ? 'text' : 'password'}
                    value={current}
                    onChange={(event) => setCurrent(event.target.value)}
                    autoComplete="current-password"
                    spellCheck={false}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="pk-input-eye"
                    aria-label={showCurrent ? '隐藏密码' : '显示密码'}
                    aria-pressed={showCurrent}
                    onClick={() => setShowCurrent((value) => !value)}
                  >
                    {showCurrent ? (
                      <EyeOff size={17} strokeWidth={1.8} />
                    ) : (
                      <Eye size={17} strokeWidth={1.8} />
                    )}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="pk-field">
              <label htmlFor={nextId}>{isEnable ? '登录密码' : '新登录密码'}</label>
              <div className="pk-password-wrap">
                <input
                  id={nextId}
                  className="pk-input pk-input-password"
                  type={showNext ? 'text' : 'password'}
                  value={next}
                  onChange={(event) => setNext(event.target.value)}
                  placeholder="至少 8 个字符"
                  autoComplete="new-password"
                  spellCheck={false}
                  autoFocus={isEnable}
                  maxLength={256}
                />
                <button
                  type="button"
                  className="pk-input-eye"
                  aria-label={showNext ? '隐藏密码' : '显示密码'}
                  aria-pressed={showNext}
                  onClick={() => setShowNext((value) => !value)}
                >
                  {showNext ? (
                    <EyeOff size={17} strokeWidth={1.8} />
                  ) : (
                    <Eye size={17} strokeWidth={1.8} />
                  )}
                </button>
              </div>
            </div>

            <div className="pk-field">
              <label htmlFor={confirmId}>{isEnable ? '确认登录密码' : '确认新登录密码'}</label>
              <div className="pk-password-wrap">
                <input
                  id={confirmId}
                  className="pk-input pk-input-password"
                  type={showConfirm ? 'text' : 'password'}
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                  spellCheck={false}
                  maxLength={256}
                />
                <button
                  type="button"
                  className="pk-input-eye"
                  aria-label={showConfirm ? '隐藏密码' : '显示密码'}
                  aria-pressed={showConfirm}
                  onClick={() => setShowConfirm((value) => !value)}
                >
                  {showConfirm ? (
                    <EyeOff size={17} strokeWidth={1.8} />
                  ) : (
                    <Eye size={17} strokeWidth={1.8} />
                  )}
                </button>
              </div>
            </div>

            <label className="pk-check" htmlFor={ackId}>
              <input
                id={ackId}
                type="checkbox"
                checked={ack}
                onChange={(event) => setAck(event.target.checked)}
              />
              <span>
                {isEnable
                  ? '我已知晓：登录密码无法找回，请妥善保管'
                  : '我已知晓：修改后旧登录密码立即失效，新登录密码无法找回'}
              </span>
            </label>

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
              <button type="submit" className="pk-btn pk-btn-primary" disabled={busy}>
                {busy ? '处理中…' : isEnable ? '开启' : '保存'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

interface DisableDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (currentPassword: string) => Promise<{ ok: boolean; error?: string }>
}

function DisablePasswordDialog({ open, onOpenChange, onSubmit }: DisableDialogProps) {
  const [current, setCurrent] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputId = useId()

  useEffect(() => {
    if (open) {
      setCurrent('')
      setError(null)
      setBusy(false)
    }
  }, [open])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (!current) {
      setError('请输入当前登录密码')
      return
    }
    setBusy(true)
    setError(null)
    const result = await onSubmit(current)
    setBusy(false)
    if (result.ok) {
      onOpenChange(false)
    } else {
      setError(result.error ?? '操作失败，请重试')
      setCurrent('')
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="pk-dialog-overlay" />
        <Dialog.Content className="pk-dialog pk-dialog-form" aria-describedby={undefined}>
          <div className="pk-dialog-head">
            <Dialog.Title className="pk-dialog-title">关闭登录密码</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="pk-icon-btn" aria-label="关闭">
                <X size={17} strokeWidth={1.9} />
              </button>
            </Dialog.Close>
          </div>

          <form className="pk-form" onSubmit={handleSubmit}>
            <div className="pk-field">
              <label htmlFor={inputId}>当前登录密码</label>
              <input
                id={inputId}
                className="pk-input"
                type="password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
                autoComplete="current-password"
                spellCheck={false}
                autoFocus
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
              <button type="submit" className="pk-btn pk-btn-danger" disabled={busy}>
                {busy ? '处理中…' : '确认关闭'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: typeof Monitor }[] = [
  { value: 'system', label: '系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon }
]

const CLOSE_OPTIONS: { value: CloseAction; label: string }[] = [
  { value: 'ask', label: '每次询问' },
  { value: 'tray', label: '隐藏到托盘' },
  { value: 'quit', label: '直接关闭' }
]

interface SwitchCardProps {
  label: string
  checked: boolean
  disabled?: boolean
  onToggle: () => void
}

function SettingSwitch({ label, checked, disabled, onToggle }: SwitchCardProps) {
  return (
    <button
      type="button"
      className={checked ? 'pk-switch is-on' : 'pk-switch'}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
    >
      <span className="pk-switch-knob" aria-hidden="true" />
    </button>
  )
}

function SwitchCard(props: SwitchCardProps) {
  return (
    <section className="pk-settings-card pk-settings-card-single" aria-label={props.label}>
      <div className="pk-setting-row">
        <span className="pk-setting-label">{props.label}</span>
        <SettingSwitch {...props} />
      </div>
    </section>
  )
}

function MiniCard({
  settings,
  onUpdateSettings
}: Pick<SettingsPageProps, 'settings' | 'onUpdateSettings'>) {
  const [expanded, setExpanded] = useState(settings.miniWidget)
  const id = useId()
  useEffect(() => setExpanded(settings.miniWidget), [settings.miniWidget])
  return (
    <section className="pk-settings-card pk-settings-card-single" aria-label="迷你界面">
      <div className="pk-setting-row">
        <button
          type="button"
          className="pk-setting-label pk-mini-expand"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronDown size={15} aria-hidden="true" />
          显示迷你界面
        </button>
        <SettingSwitch
          label="显示迷你界面"
          checked={settings.miniWidget}
          onToggle={() => void onUpdateSettings({ miniWidget: !settings.miniWidget })}
        />
      </div>
      <div id={id} className="pk-mini-panel" inert={!expanded}>
        <div>
          <div className="pk-setting-row pk-setting-row-sub pk-mini-option">
            <span className="pk-setting-label">隐藏托盘图标</span>
            <SettingSwitch
              label="隐藏托盘图标"
              disabled={!settings.miniWidget}
              checked={settings.miniWidget && settings.hideTray}
              onToggle={() => void onUpdateSettings({ hideTray: !settings.hideTray })}
            />
          </div>
        </div>
      </div>
    </section>
  )
}

function AutoStartCard({ onToast }: Pick<SettingsPageProps, 'onToast'>) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (saving) return
    let active = true
    const refresh = async () => {
      try {
        const value = await window.passkeeper.getAutoStart()
        if (active) setEnabled(value)
      } catch {
        if (active) {
          setEnabled(null)
          onToast('无法读取开机自动启动状态')
        }
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [onToast, saving])

  const toggle = async () => {
    if (enabled === null || saving) return
    setSaving(true)
    try {
      setEnabled(await window.passkeeper.setAutoStart(!enabled))
    } catch {
      onToast('修改失败，请检查 Windows 启动应用设置')
    } finally {
      setSaving(false)
    }
  }

  return (
    <SwitchCard
      label="开机自动启动"
      checked={enabled === true}
      disabled={enabled === null || saving}
      onToggle={toggle}
    />
  )
}

export function SettingsPage({
  settings,
  mode,
  vaultPath,
  version,
  onUpdateSettings,
  onModeChanged,
  onModalChange,
  onToast
}: SettingsPageProps) {
  const [dialog, setDialog] = useState<DialogKind>(null)
  const [locationDialogOpen, setLocationDialogOpen] = useState(false)
  const [locationBusy, setLocationBusy] = useState(false)
  const isPasswordMode = mode === 'password'

  useEffect(() => {
    onModalChange(dialog !== null || locationDialogOpen)
  }, [dialog, locationDialogOpen, onModalChange])

  const handleConfirmLocation = async () => {
    if (locationBusy) return
    setLocationBusy(true)
    try {
      const selection = await window.passkeeper.selectDataFolder()
      if (!selection.ok || !selection.path) {
        setLocationBusy(false)
        if (selection.canceled) setLocationDialogOpen(false)
        else if (selection.error) onToast('无法选择文件夹')
        return
      }
      const currentDir = vaultPath.replace(/[\\/][^\\/]+$/, '')
      const same =
        selection.path.replace(/[\\/]+$/, '').toLowerCase() ===
        currentDir.replace(/[\\/]+$/, '').toLowerCase()
      if (same) {
        setLocationBusy(false)
        setLocationDialogOpen(false)
        onToast('已在当前保存位置')
        return
      }
      const result = await window.passkeeper.changeDataLocation(selection.path)
      if (result.ok) {
        window.location.reload()
        return
      }
      setLocationBusy(false)
      setLocationDialogOpen(false)
      const message =
        result.error === 'TARGET_OCCUPIED'
          ? '该文件夹中已存在数据文件，请选择其他文件夹'
          : result.error === 'SAME_LOCATION'
            ? '已在当前保存位置'
            : '修改保存位置失败，请检查文件夹权限或磁盘空间'
      onToast(message)
    } catch {
      setLocationBusy(false)
      setLocationDialogOpen(false)
      onToast('修改保存位置失败')
    }
  }

  useEffect(() => {
    return () => {
      onModalChange(false)
    }
  }, [onModalChange])

  const handleEnableSubmit = async ({ next }: { next: string }) => {
    const result = await window.passkeeper.setMasterPassword(next)
    if (result.ok && result.mode) {
      onModeChanged(result.mode, result.items)
      return { ok: true }
    }
    return { ok: false, error: mapPasswordError(result.error) }
  }

  const handleChangeSubmit = async ({ current, next }: { current?: string; next: string }) => {
    const result = await window.passkeeper.changePassword(current ?? '', next)
    if (result.ok) {
      onToast('登录密码已修改')
      return { ok: true }
    }
    return { ok: false, error: mapPasswordError(result.error) }
  }

  const handleDisableSubmit = async (current: string) => {
    const result = await window.passkeeper.disablePassword(current)
    if (result.ok && result.mode) {
      onModeChanged(result.mode, result.items)
      return { ok: true }
    }
    return { ok: false, error: mapPasswordError(result.error) }
  }

  const handleLoginToggle = () => {
    setDialog(isPasswordMode ? 'disable' : 'enable')
  }

  return (
    <main className="pk-main">
      <div className="pk-titlebar" aria-hidden="true" />
      <div className="pk-main-inner pk-settings-inner">
        <header className="pk-header">
          <h1 className="pk-heading">设置</h1>
        </header>

        <div className="pk-scroll">
          <div className="pk-settings-stack">
            <section className="pk-settings-card" aria-label="登录保护">
              <div className="pk-setting-row">
                <span className="pk-setting-label" id="pk-login-label">
                  设置登录密码
                </span>
                <button
                  type="button"
                  className={`pk-switch ${isPasswordMode ? 'is-on' : ''}`}
                  role="switch"
                  aria-checked={isPasswordMode}
                  aria-labelledby="pk-login-label"
                  onClick={handleLoginToggle}
                >
                  <span className="pk-switch-knob" aria-hidden="true" />
                </button>
              </div>
              {isPasswordMode ? (
                <div className="pk-setting-row pk-setting-row-sub">
                  <span className="pk-setting-label">登录密码</span>
                  <button
                    type="button"
                    className="pk-btn pk-btn-soft pk-btn-sm"
                    onClick={() => setDialog('change')}
                  >
                    修改
                  </button>
                </div>
              ) : null}
            </section>

            <MiniCard settings={settings} onUpdateSettings={onUpdateSettings} />
            <AutoStartCard onToast={onToast} />

            <section className="pk-settings-card" aria-label="外观与行为">
              <div className="pk-setting-row">
                <span className="pk-setting-label" id="pk-theme-label">
                  主题
                </span>
                <div className="pk-seg" role="group" aria-labelledby="pk-theme-label">
                  {THEME_OPTIONS.map((option) => {
                    const Icon = option.icon
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={settings.themeMode === option.value ? 'is-active' : ''}
                        aria-pressed={settings.themeMode === option.value}
                        onClick={() => void onUpdateSettings({ themeMode: option.value })}
                      >
                        <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="pk-setting-row">
                <span className="pk-setting-label" id="pk-view-label">
                  默认视图
                </span>
                <div className="pk-seg" role="group" aria-labelledby="pk-view-label">
                  <button
                    type="button"
                    className={settings.viewMode === 'rows' ? 'is-active' : ''}
                    aria-label="横条视图"
                    aria-pressed={settings.viewMode === 'rows'}
                    onClick={() => void onUpdateSettings({ viewMode: 'rows' })}
                  >
                    <Rows3 size={15} strokeWidth={1.8} aria-hidden="true" />
                    横条
                  </button>
                  <button
                    type="button"
                    className={settings.viewMode === 'cards' ? 'is-active' : ''}
                    aria-label="卡片视图"
                    aria-pressed={settings.viewMode === 'cards'}
                    onClick={() => void onUpdateSettings({ viewMode: 'cards' })}
                  >
                    <LayoutGrid size={14} strokeWidth={1.8} aria-hidden="true" />
                    卡片
                  </button>
                </div>
              </div>

              <div className="pk-setting-row">
                <span className="pk-setting-label" id="pk-close-label">
                  关闭窗口时
                </span>
                <div className="pk-seg" role="group" aria-labelledby="pk-close-label">
                  {CLOSE_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={settings.closeAction === option.value ? 'is-active' : ''}
                      aria-pressed={settings.closeAction === option.value}
                      onClick={() => void onUpdateSettings({ closeAction: option.value })}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section className="pk-settings-card pk-settings-card-single" aria-label="数据">
              <div className="pk-setting-row">
                <span className="pk-setting-label">数据保存位置</span>
                <span className="pk-path-row">
                  <code className="pk-path">{vaultPath}</code>
                  <button
                    type="button"
                    className="pk-icon-btn pk-icon-btn-sm"
                    aria-label="修改文件保存位置"
                    onClick={() => setLocationDialogOpen(true)}
                  >
                    <FolderOpen size={16} strokeWidth={1.8} />
                  </button>
                </span>
              </div>
            </section>

            <section className="pk-settings-card pk-settings-card-meta" aria-label="关于">
              <div className="pk-setting-row">
                <span className="pk-setting-label">版本</span>
                <span className="pk-setting-value">v{version}</span>
              </div>
            </section>
          </div>
        </div>
      </div>

      <MasterPasswordDialog
        open={dialog === 'enable' || dialog === 'change'}
        variant={dialog === 'change' ? 'change' : 'enable'}
        onOpenChange={(open) =>
          setDialog(open ? (dialog === 'change' ? 'change' : 'enable') : null)
        }
        onSubmit={dialog === 'change' ? handleChangeSubmit : handleEnableSubmit}
      />

      <DisablePasswordDialog
        open={dialog === 'disable'}
        onOpenChange={(open) => setDialog(open ? 'disable' : null)}
        onSubmit={handleDisableSubmit}
      />

      <ConfirmDialog
        open={locationDialogOpen}
        title="修改文件保存位置"
        description="原本的文件会迁移到新路径下"
        confirmLabel="选择文件夹"
        busy={locationBusy}
        onOpenChange={(open) => {
          if (!open && !locationBusy) setLocationDialogOpen(false)
        }}
        onConfirm={() => void handleConfirmLocation()}
      />
    </main>
  )
}
