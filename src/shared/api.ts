import type {
  AppSettings,
  BootstrapResult,
  GetItemResult,
  ItemsResult,
  ModeChangeResult,
  NavigateTarget,
  OpResult,
  SelectFolderResult,
  SettingsResult,
  UnlockResult,
  VaultItemInput
} from './contracts'

export interface PasskeeperApi {
  bootstrap: () => Promise<BootstrapResult>
  unlock: (password: string) => Promise<UnlockResult>
  setMasterPassword: (password: string) => Promise<ModeChangeResult>
  disablePassword: (currentPassword: string) => Promise<ModeChangeResult>
  changePassword: (currentPassword: string, nextPassword: string) => Promise<ModeChangeResult>

  getItem: (id: string) => Promise<GetItemResult>
  createItem: (input: VaultItemInput) => Promise<ItemsResult>
  updateItem: (id: string, input: VaultItemInput) => Promise<ItemsResult>
  removeItem: (id: string) => Promise<ItemsResult>
  setFavorite: (id: string, favorite: boolean) => Promise<ItemsResult>
  reorderItems: (orderedIds: string[]) => Promise<ItemsResult>
  copyCardField: (id: string, field: 'username' | 'expiry' | 'cvv') => Promise<OpResult>
  copyPassword: (id: string) => Promise<OpResult>

  updateSettings: (patch: Partial<AppSettings>) => Promise<SettingsResult>
  getAutoStart: () => Promise<boolean>
  setAutoStart: (enabled: boolean) => Promise<boolean>
  openDataFolder: () => Promise<OpResult>
  selectDataFolder: () => Promise<SelectFolderResult>
  changeDataLocation: (targetDir: string) => Promise<OpResult>
  quitApp: () => void
  hideToTray: () => void
  cancelClosePrompt: () => void
  setOverlayDimmed: (dimmed: boolean) => void

  onMiniHidden: (callback: () => void) => () => void
  onCloseRequested: (callback: () => void) => () => void
  onNavigate: (callback: (target: NavigateTarget) => void) => () => void
}
