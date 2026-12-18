import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { MiniApi, MiniRect, MiniTarget } from '../shared/miniApi'
import type { EffectiveTheme } from '../shared/contracts'

// Cache the latest values at preload time so the renderer never misses a
// message sent before React mounts (e.g. theme sent on did-finish-load).
let currentTheme: EffectiveTheme | null = null
let currentExpanded: boolean | null = null
let expandRight = false

ipcRenderer.on('mini:theme', (_event, theme: unknown) => {
  if (theme === 'light' || theme === 'dark') currentTheme = theme
})
ipcRenderer.on('mini:expanded', (_event, expanded: unknown, right: unknown) => {
  expandRight = right === true
  if (typeof expanded === 'boolean') currentExpanded = expanded
})

const api: MiniApi = {
  setExpanded: (expanded: boolean) => {
    if (typeof expanded !== 'boolean') return
    ipcRenderer.send('mini:setExpanded', expanded)
  },
  setPressing: (pressing: boolean) => {
    if (typeof pressing !== 'boolean') return
    ipcRenderer.send('mini:setPressing', pressing)
  },
  startNativeDrag: (x, y) => {
    ipcRenderer.send('mini:startNativeDrag', x, y)
  },
  reportPillRect: (rect: MiniRect) => {
    if (!rect || typeof rect !== 'object') return
    const { x, y, width, height } = rect
    if (
      ![x, y, width, height].every((value) => typeof value === 'number' && Number.isFinite(value))
    ) {
      return
    }
    ipcRenderer.send('mini:pillRect', { x, y, width, height })
  },
  open: (target: MiniTarget) => {
    if (target !== 'vault' && target !== 'cards') return
    ipcRenderer.send('mini:open', target)
  },
  getState: () => ({
    theme: currentTheme ?? 'light',
    expanded: currentExpanded ?? false,
    expandRight
  }),
  onTheme: (callback: (theme: EffectiveTheme) => void) => {
    if (currentTheme !== null) callback(currentTheme)
    const listener = (_event: IpcRendererEvent, theme: EffectiveTheme) => {
      if (theme === 'light' || theme === 'dark') callback(theme)
    }
    ipcRenderer.on('mini:theme', listener)
    return () => {
      ipcRenderer.removeListener('mini:theme', listener)
    }
  },
  onExpanded: (callback: (expanded: boolean, right: boolean) => void) => {
    if (currentExpanded !== null) callback(currentExpanded, expandRight)
    const listener = (_event: IpcRendererEvent, expanded: boolean) => {
      if (typeof expanded === 'boolean') callback(expanded, expandRight)
    }
    ipcRenderer.on('mini:expanded', listener)
    return () => {
      ipcRenderer.removeListener('mini:expanded', listener)
    }
  },
  onDragEnded: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('mini:dragEnded', listener)
    return () => {
      ipcRenderer.removeListener('mini:dragEnded', listener)
    }
  }
}

contextBridge.exposeInMainWorld('passkeeperMini', api)
