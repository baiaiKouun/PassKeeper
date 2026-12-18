import type { PasskeeperApi } from '../../shared/api'
import type { MiniApi } from '../../shared/miniApi'
import type { TrayMenuApi } from '../../shared/trayMenuApi'

declare global {
  interface Window {
    passkeeper: PasskeeperApi
    passkeeperMini: MiniApi
    passkeeperTrayMenu: TrayMenuApi
  }
}

export {}
