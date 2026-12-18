import { contextBridge, ipcRenderer } from 'electron'
import type { PasskeeperApi } from '../shared/api'
import type {
  AppSettings,
  EffectiveTheme,
  NavigateTarget,
  VaultItemInput
} from '../shared/contracts'

const api: PasskeeperApi = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  unlock: (password: string) => ipcRenderer.invoke('vault:unlock', password),
  setMasterPassword: (password: string) => ipcRenderer.invoke('vault:setPassword', password),
  disablePassword: (currentPassword: string) =>
    ipcRenderer.invoke('vault:disablePassword', currentPassword),
  changePassword: (currentPassword: string, nextPassword: string) =>
    ipcRenderer.invoke('vault:changePassword', { currentPassword, nextPassword }),

  getItem: (id: string) => ipcRenderer.invoke('items:get', id),
  createItem: (input: VaultItemInput) => ipcRenderer.invoke('items:create', input),
  updateItem: (id: string, input: VaultItemInput) =>
    ipcRenderer.invoke('items:update', { id, input }),
  removeItem: (id: string) => ipcRenderer.invoke('items:remove', id),
  setFavorite: (id: string, favorite: boolean) =>
    ipcRenderer.invoke('items:favorite', { id, favorite }),
  reorderItems: (orderedIds: string[]) => ipcRenderer.invoke('items:reorder', orderedIds),
  copyPassword: (id: string) => ipcRenderer.invoke('items:copy', id),

  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
  getAutoStart: () => ipcRenderer.invoke('settings:getAutoStart'),
  setAutoStart: (enabled) => ipcRenderer.invoke('settings:setAutoStart', enabled),
  openDataFolder: () => ipcRenderer.invoke('app:openDataFolder'),
  selectDataFolder: () => ipcRenderer.invoke('app:selectDataFolder'),
  changeDataLocation: (targetDir: string) =>
    ipcRenderer.invoke('app:changeDataLocation', targetDir),
  setEffectiveTheme: (theme: EffectiveTheme) => ipcRenderer.invoke('app:setEffectiveTheme', theme),
  quitApp: () => {
    ipcRenderer.send('app:quit')
  },
  hideToTray: () => {
    ipcRenderer.send('window:hideToTray')
  },
  cancelClosePrompt: () => {
    ipcRenderer.send('window:cancelClosePrompt')
  },
  setOverlayDimmed: (dimmed: boolean) => {
    ipcRenderer.send('window:setOverlayDimmed', dimmed)
  },

  onHideMiniRequested: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('mini:hideRequested', listener)
    return () => ipcRenderer.removeListener('mini:hideRequested', listener)
  },
  onCloseRequested: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('window:close-requested', listener)
    return () => {
      ipcRenderer.removeListener('window:close-requested', listener)
    }
  },

  onNavigate: (callback: (target: NavigateTarget) => void) => {
    const listener = (_event: unknown, target: NavigateTarget) => callback(target)
    ipcRenderer.on('app:navigate', listener)
    return () => {
      ipcRenderer.removeListener('app:navigate', listener)
    }
  }
}

contextBridge.exposeInMainWorld('passkeeper', api)
