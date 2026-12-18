import { app } from 'electron'

function loginItem() {
  if (process.platform !== 'win32') throw new Error('UNSUPPORTED')
  return {
    name: app.isPackaged ? 'PassKeeper' : 'PassKeeper.Dev',
    path: process.execPath,
    args: app.isPackaged ? [] : [`"${app.getAppPath()}"`]
  }
}

function readLoginItem() {
  const options = loginItem()
  return app
    .getLoginItemSettings(options)
    .launchItems.find((item) => item.scope === 'user' && item.name === options.name)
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
