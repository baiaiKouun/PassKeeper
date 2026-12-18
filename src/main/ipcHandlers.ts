import { app, clipboard, dialog, ipcMain, shell, type OpenDialogOptions } from 'electron'
import { isAbsolute } from 'node:path'
import type { MiniWindowManager } from './windows/miniWindow'
import type { VaultService } from './vault/vaultService'
import type { WindowManager } from './windows/windowManager'
import { getAutoStart, setAutoStart } from './autoStart'

async function writePasswordToClipboard(password: string): Promise<{ ok: boolean }> {
  if (typeof password !== 'string' || password.length === 0 || password.length > 1024) {
    return { ok: false }
  }
  await clipboard.writeText(password)
  return { ok: true }
}

function readRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

interface IpcHandlerOptions {
  anchorDir: string
}

/** Single IPC boundary: validates renderer payloads and delegates to VaultService / WindowManager. */
export function registerIpcHandlers(
  service: VaultService,
  windows: WindowManager,
  mini: MiniWindowManager,
  options: IpcHandlerOptions
): void {
  ipcMain.handle('app:bootstrap', async () => {
    const result = await service.bootstrap()
    mini.sync(result.settings.miniWidget)
    windows.setCloseAction(result.settings.closeAction)
    return result
  })

  ipcMain.handle('vault:unlock', async (_event, password: unknown) => service.unlock(password))
  ipcMain.handle('vault:setPassword', async (_event, password: unknown) =>
    service.setMasterPassword(password)
  )
  ipcMain.handle('vault:disablePassword', async (_event, currentPassword: unknown) =>
    service.disablePassword(currentPassword)
  )
  ipcMain.handle('vault:changePassword', async (_event, payload: unknown) => {
    const data = readRecord(payload)
    if (!data) return { ok: false, error: 'INVALID_INPUT' }
    return service.changePassword(data.currentPassword, data.nextPassword)
  })

  ipcMain.handle('items:get', (_event, id: unknown) => service.getItem(id))
  ipcMain.handle('items:create', (_event, input: unknown) => service.createItem(input))
  ipcMain.handle('items:update', (_event, payload: unknown) => {
    const data = readRecord(payload)
    if (!data) return { ok: false, error: 'INVALID_INPUT' }
    return service.updateItem(data.id, data.input)
  })
  ipcMain.handle('items:remove', (_event, id: unknown) => service.removeItem(id))
  ipcMain.handle('items:favorite', (_event, payload: unknown) => {
    const data = readRecord(payload)
    if (!data) return { ok: false, error: 'INVALID_INPUT' }
    return service.setFavorite(data.id, data.favorite)
  })
  ipcMain.handle('items:reorder', (_event, orderedIds: unknown) => service.reorderItems(orderedIds))
  ipcMain.handle('items:copy', async (_event, id: unknown) => {
    const result = service.getPasswordForCopy(id)
    if (!result.ok) return { ok: false, error: result.error }
    try {
      return await writePasswordToClipboard(result.password)
    } catch {
      return { ok: false, error: 'COPY_FAILED' }
    }
  })

  ipcMain.handle('settings:getAutoStart', () => getAutoStart())
  ipcMain.handle('settings:setAutoStart', (event, enabled: unknown) => {
    if (event.sender !== windows.getWindow()?.webContents || typeof enabled !== 'boolean') {
      throw new Error('INVALID_INPUT')
    }
    return setAutoStart(enabled)
  })

  ipcMain.handle('settings:update', async (_event, patch: unknown) => {
    const result = await service.updateSettings(patch)
    if (result.ok && result.settings) {
      const settings = result.settings
      mini.sync(settings.miniWidget)
      windows.setCloseAction(settings.closeAction)
    }
    return result
  })

  ipcMain.handle('app:openDataFolder', async () => {
    try {
      const error = await shell.openPath(service.getDataDir())
      return { ok: error === '' }
    } catch {
      return { ok: false, error: 'OPEN_FAILED' }
    }
  })

  ipcMain.handle('app:selectDataFolder', async () => {
    try {
      const parent = windows.getWindow()
      const dialogOptions: OpenDialogOptions = {
        title: '选择数据保存位置',
        defaultPath: service.getDataDir(),
        properties: ['openDirectory', 'createDirectory']
      }
      const result = parent
        ? await dialog.showOpenDialog(parent, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions)
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true }
      }
      return { ok: true, path: result.filePaths[0] }
    } catch {
      return { ok: false, error: 'SELECT_FAILED' }
    }
  })

  ipcMain.handle('app:changeDataLocation', async (_event, targetDir: unknown) => {
    if (
      typeof targetDir !== 'string' ||
      targetDir.length === 0 ||
      targetDir.length > 1024 ||
      !isAbsolute(targetDir)
    ) {
      return { ok: false, error: 'INVALID_INPUT' }
    }
    const result = await service.relocate(targetDir, options.anchorDir)
    if (!result.ok) return result
    setTimeout(() => {
      app.relaunch()
      windows.quit()
    }, 600)
    return { ok: true }
  })

  ipcMain.handle('app:setEffectiveTheme', (_event, theme: unknown) => {
    if (theme !== 'light' && theme !== 'dark') return { ok: false, error: 'INVALID_INPUT' }
    windows.setTheme(theme)
    mini.setTheme(theme)
    return { ok: true }
  })

  ipcMain.on('app:quit', () => {
    windows.quit()
  })

  ipcMain.on('window:hideToTray', () => {
    windows.hideToTray()
  })

  ipcMain.on('window:cancelClosePrompt', () => {
    windows.cancelClosePrompt()
  })

  ipcMain.on('window:setOverlayDimmed', (_event, dimmed: unknown) => {
    if (typeof dimmed !== 'boolean') return
    windows.setOverlayDimmed(dimmed)
  })

  ipcMain.on('mini:setExpanded', (event, expanded: unknown) => {
    if (typeof expanded !== 'boolean') return
    if (!mini.ownsWebContents(event.sender)) return
    mini.setExpanded(expanded)
  })

  ipcMain.on('mini:setPressing', (event, pressing: unknown) => {
    if (typeof pressing !== 'boolean') return
    if (!mini.ownsWebContents(event.sender)) return
    mini.setPressing(pressing)
  })

  ipcMain.on('mini:startNativeDrag', (event, x: unknown, y: unknown) => {
    if (!mini.ownsWebContents(event.sender)) return
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return
    }
    mini.startNativeDrag(x, y)
  })

  ipcMain.on('mini:pillRect', (event, rect: unknown) => {
    if (!mini.ownsWebContents(event.sender)) return
    const data = readRecord(rect)
    if (!data) return
    const { x, y, width, height } = data
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      ![x, y, width, height].every((value) => Number.isFinite(value))
    ) {
      return
    }
    mini.setPillRect({ x, y, width, height })
  })

  ipcMain.on('mini:open', (event, target: unknown) => {
    if (target !== 'vault' && target !== 'cards') return
    if (!mini.ownsWebContents(event.sender)) return
    windows.showWithTarget(target)
  })

  ipcMain.on('tray:select', (event, action: unknown) => {
    if (!windows.ownsTrayMenuWebContents(event.sender)) return
    if (action !== 'show' && action !== 'settings' && action !== 'hideMini' && action !== 'quit')
      return
    windows.handleTrayAction(action)
  })

  ipcMain.on('tray:close', (event) => {
    if (!windows.ownsTrayMenuWebContents(event.sender)) return
    windows.hideTrayMenu()
  })
}
