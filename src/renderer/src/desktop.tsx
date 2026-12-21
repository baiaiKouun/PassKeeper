import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Minus, Square, X } from 'lucide-react'
import {
  VaultItemEditableSchema,
  AppSettingsPatchSchema,
  type NavigateTarget
} from '../../shared/contracts'
const win = getCurrentWindow()
const call = <T,>(op: string, args: unknown[] = []): Promise<T> => invoke('request', { op, args })
function subscribe<T>(name: string, callback: (value: T) => void) {
  let active = true
  const off = listen<T>(name, (e) => {
    if (active) callback(e.payload)
  })
  return () => {
    active = false
    void off.then((stop) => stop())
  }
}
let pending = new URLSearchParams(location.search).get('page') as NavigateTarget | null
let navigate: ((target: NavigateTarget) => void) | undefined
subscribe<NavigateTarget>('navigate', (target) => {
  if (navigate) navigate(target)
  else pending = target
})
window.passkeeper = {
  bootstrap: () => call('bootstrap'),
  unlock: (p) => call('unlock', [p]),
  setMasterPassword: (p) => call('set', [p]),
  disablePassword: (p) => call('disable', [p]),
  changePassword: (p, next) => call('change', [p, next]),
  getItem: (id) => call('get', [id]),
  createItem: (x) => call('create', [VaultItemEditableSchema.parse(x)]),
  updateItem: (id, x) => call('update', [id, VaultItemEditableSchema.parse(x)]),
  removeItem: (id) => call('remove', [id]),
  setFavorite: (id, value) => call('favorite', [id, value]),
  reorderItems: (ids) => call('order', [ids]),
  copyCardField: (id, field) => call('copy', [id, field]),
  copyPassword: (id) => call('copy', [id, 'password']),
  updateSettings: (patch) => call('settings', [AppSettingsPatchSchema.parse(patch)]),
  getAutoStart: () => call('auto'),
  setAutoStart: (enabled) => call('startup', [enabled]),
  openDataFolder: () => call('folder'),
  selectDataFolder: () => call('select'),
  changeDataLocation: (path) => call('move', [path]),
  quitApp: () => void call('exit'),
  hideToTray: () => void call('hide'),
  cancelClosePrompt: () => void call('cancel'),
  setOverlayDimmed: (value) => {
    document.documentElement.classList.toggle('modal', value)
    void call('modal', [value])
  },
  onMiniHidden: (cb) => subscribe('mini-hidden', cb),
  onCloseRequested: (cb) => subscribe('close-requested', cb),
  onNavigate: (cb) => {
    navigate = cb
    if (pending) {
      cb(pending)
      pending = null
    }
    return () => {
      navigate = undefined
    }
  }
}
export function Caption() {
  return (
    <div
      className="caption"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && e.button === 0) {
          if (e.detail === 2) void win.toggleMaximize()
          else void win.startDragging()
        }
      }}
    >
      <button aria-label="最小化" onClick={() => void win.minimize()}>
        <Minus size={14} />
      </button>
      <button aria-label="最大化或还原" onClick={() => void win.toggleMaximize()}>
        <Square size={12} />
      </button>
      <button aria-label="关闭窗口" onClick={() => void win.close()}>
        <X size={16} />
      </button>
    </div>
  )
}
