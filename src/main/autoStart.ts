import { app } from 'electron'

const backgroundArg = '--passkeeper-background'

export function isBackgroundLaunch(): boolean {
  return process.argv.includes(backgroundArg)
}

function loginItem() {
  if (process.platform !== 'win32') throw new Error('UNSUPPORTED')
  return {
    name: app.isPackaged ? 'PassKeeper' : 'PassKeeper.Dev',
    path: process.execPath,
    args: app.isPackaged ? [backgroundArg] : [`"${app.getAppPath()}"`, backgroundArg]
  }
}

function readLoginItem(options = loginItem()) {
  return app
    .getLoginItemSettings(options)
    .launchItems.find((item) => item.scope === 'user' && item.name === options.name)
}

export function migrateAutoStart(): void {
  const options = loginItem()
  const legacyArgs = options.args.slice(0, -1)
  const item = readLoginItem({ ...options, args: legacyArgs })
  if (item?.enabled && item.args.length === legacyArgs.length) setAutoStart(true)
}

export function getAutoStart(): boolean {
  return readLoginItem()?.enabled ?? false
}

export function setAutoStart(enabled: boolean): boolean {
  app.setLoginItemSettings({ ...loginItem(), openAtLogin: enabled, enabled })
  const item = readLoginItem()
  if (enabled ? !item?.enabled : item !== undefined) throw new Error('STARTUP_UPDATE_FAILED')
  return enabled
}
