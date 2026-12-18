import type { EffectiveTheme } from './contracts'

export type TrayMenuAction = 'show' | 'settings' | 'quit'

export interface TrayMenuApi {
  getTheme: () => EffectiveTheme
  onTheme: (callback: (theme: EffectiveTheme) => void) => () => void
  select: (action: TrayMenuAction) => void
  close: () => void
}
