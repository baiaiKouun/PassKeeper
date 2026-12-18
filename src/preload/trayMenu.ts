import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EffectiveTheme } from '../shared/contracts'
import type { TrayMenuAction, TrayMenuApi } from '../shared/trayMenuApi'

// Cache the latest theme at preload time so the renderer never misses a
// message sent before React mounts (the main process pushes the theme right
// before showing the popup).
let currentTheme: EffectiveTheme = process.argv.includes('--passkeeper-menu-theme=dark')
  ? 'dark'
  : 'light'

ipcRenderer.on('tray:theme', (_event, theme: unknown) => {
  if (theme === 'light' || theme === 'dark') currentTheme = theme
})

const api: TrayMenuApi = {
  getTheme: () => currentTheme,
  onTheme: (callback: (theme: EffectiveTheme) => void) => {
    callback(currentTheme)
    const listener = (_event: IpcRendererEvent, theme: EffectiveTheme) => {
      if (theme === 'light' || theme === 'dark') callback(theme)
    }
    ipcRenderer.on('tray:theme', listener)
    return () => {
      ipcRenderer.removeListener('tray:theme', listener)
    }
  },
  select: (action: TrayMenuAction) => {
    if (action !== 'show' && action !== 'settings' && action !== 'hideMini' && action !== 'quit')
      return
    ipcRenderer.send('tray:select', action)
  },
  close: () => {
    ipcRenderer.send('tray:close')
  }
}

contextBridge.exposeInMainWorld('passkeeperTrayMenu', api)
