import { app, Menu, safeStorage } from 'electron'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DpapiAdapter } from './vault/vaultService'
import { VaultService } from './vault/vaultService'
import { WindowManager } from './windows/windowManager'
import { MiniWindowManager } from './windows/miniWindow'
import { registerIpcHandlers } from './ipcHandlers'
import { isBackgroundLaunch, migrateAutoStart } from './autoStart'
import { resolveDataDir } from './vault/dataLocation'
import { configureOfflineSession, installWebContentsGuards } from './offlineSession'

app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('disable-domain-reliability')
app.commandLine.appendSwitch('disable-features', 'Translate,MediaRouter,OptimizationHints')

function resolveAnchorDir(): string {
  if (process.env.PASSKEEPER_DATA_DIR) {
    return process.env.PASSKEEPER_DATA_DIR
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return join(process.env.LOCALAPPDATA, 'PassKeeper')
  }
  return join(app.getPath('userData'), 'PassKeeper')
}

function makeDpapiAdapter(): DpapiAdapter {
  return {
    isAvailable: async () => {
      try {
        return await safeStorage.isAsyncEncryptionAvailable()
      } catch {
        return false
      }
    },
    encrypt: async (plain: Buffer) => safeStorage.encryptStringAsync(plain.toString('base64')),
    decrypt: async (cipher: Buffer) => {
      const result = await safeStorage.decryptStringAsync(cipher)
      return Buffer.from(result.result, 'base64')
    }
  }
}

/**
 * Windows caches the taskbar icon per AppUserModelID, so an unpackaged dev run
 * can keep showing an icon from an earlier launch even after build/icon.ico
 * changes. Deriving the dev AUMID from the icon contents forces a fresh
 * taskbar entry whenever the icon is regenerated; packaged builds keep the
 * stable AUMID that matches the installer shortcut.
 */
function resolveAppUserModelId(): string {
  if (app.isPackaged) return 'com.passkeeper.desktop'
  try {
    const icon = readFileSync(join(__dirname, '../../build/icon.ico'))
    const digest = createHash('sha1').update(icon).digest('hex').slice(0, 8)
    return `com.passkeeper.desktop.dev.${digest}`
  } catch {
    return 'com.passkeeper.desktop.dev'
  }
}

let vaultService: VaultService | null = null
const windows = new WindowManager()
let mini: MiniWindowManager | null = null

app.whenReady().then(async () => {
  if (process.platform === 'win32') {
    app.setAppUserModelId(resolveAppUserModelId())
    try {
      migrateAutoStart()
    } catch {
      console.warn('无法更新开机自启项')
    }
  }
  Menu.setApplicationMenu(null)
  installWebContentsGuards()
  configureOfflineSession()

  const anchorDir = resolveAnchorDir()
  const dataDir = await resolveDataDir(anchorDir)
  vaultService = new VaultService({
    dataDir,
    version: app.getVersion(),
    dpapi: makeDpapiAdapter()
  })
  mini = new MiniWindowManager(windows)
  registerIpcHandlers(vaultService, windows, mini, { anchorDir })
  windows.createWindow({ startHidden: isBackgroundLaunch() })

  app.on('activate', () => {
    if (!windows.hasWindow()) windows.createWindow()
  })
})

app.on('before-quit', () => {
  windows.prepareToQuit()
  mini?.dispose()
  vaultService?.dispose()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
