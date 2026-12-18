export type {
  EffectiveTheme,
  ThemeMode,
  VaultItemFull,
  VaultItemInput,
  VaultItemSummary,
  VaultMode,
  ViewMode
} from '../../shared/contracts'

export type TileTone = 'sage' | 'clay' | 'slate' | 'taupe' | 'sand' | 'plum'

export interface PasswordItem {
  id: string
  title: string
  username: string
  hasPassword: boolean
  favorite: boolean
  icon?: string
  symbol: string
  tone: TileTone
}
