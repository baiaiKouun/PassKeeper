import { z } from 'zod'

export const MAX_ICON_BYTES = 64 * 1024
export const MAX_ICON_DATA_URL_CHARS = Math.ceil((MAX_ICON_BYTES * 4) / 3) + 64

export const ICON_DATA_URL_PATTERN = /^data:image\/(?:webp|png);base64,[A-Za-z0-9+/]+={0,2}$/

export function iconByteLength(dataUrl: string): number {
  if (!ICON_DATA_URL_PATTERN.test(dataUrl)) return -1
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.floor((base64.length * 3) / 4) - padding
}

export function isValidIconDataUrl(value: string): boolean {
  if (value.length > MAX_ICON_DATA_URL_CHARS) return false
  const bytes = iconByteLength(value)
  return bytes > 0 && bytes <= MAX_ICON_BYTES
}

export const MasterPasswordSchema = z.string().min(8, '至少 8 个字符').max(256, '最多 256 个字符')

export const VaultItemEditableSchema = z.object({
  title: z.string().trim().min(1, '请输入名称').max(120, '名称过长'),
  username: z.string().trim().min(1, '请输入账号').max(200, '账号过长'),
  password: z.string().max(1024, '密码过长').default(''),
  url: z.string().trim().max(400, '网址过长'),
  notes: z.string().max(2000, '备注过长'),
  icon: z
    .string()
    .max(MAX_ICON_DATA_URL_CHARS)
    .refine(isValidIconDataUrl, '图标格式无效')
    .nullable()
    .optional()
})

export type VaultItemInput = z.input<typeof VaultItemEditableSchema>

export const VaultItemSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(120),
  username: z.string().max(200),
  password: z.string().max(1024),
  url: z.string().max(400),
  notes: z.string().max(2000),
  favorite: z.boolean(),
  icon: z
    .string()
    .max(MAX_ICON_DATA_URL_CHARS)
    .refine(isValidIconDataUrl, '图标格式无效')
    .optional(),
  createdAt: z.string().min(1).max(64),
  updatedAt: z.string().min(1).max(64)
})

export type VaultItemFull = z.infer<typeof VaultItemSchema>

export const VaultDataSchema = z.object({
  schemaVersion: z.literal(1),
  items: z.array(VaultItemSchema).max(5000)
})

export type VaultData = z.infer<typeof VaultDataSchema>

export interface VaultItemSummary {
  id: string
  title: string
  username: string
  hasPassword: boolean
  favorite: boolean
  icon?: string
}

export function toItemSummary(item: VaultItemFull): VaultItemSummary {
  const summary: VaultItemSummary = {
    id: item.id,
    title: item.title,
    username: item.username,
    hasPassword: item.password.length > 0,
    favorite: item.favorite
  }
  if (item.icon) summary.icon = item.icon
  return summary
}

export const ViewModeSchema = z.enum(['rows', 'cards'])
export type ViewMode = z.infer<typeof ViewModeSchema>

export const ThemeModeSchema = z.enum(['system', 'light', 'dark'])
export type ThemeMode = z.infer<typeof ThemeModeSchema>

export const CloseActionSchema = z.enum(['ask', 'tray', 'quit'])
export type CloseAction = z.infer<typeof CloseActionSchema>

export const AppSettingsSchema = z.object({
  themeMode: ThemeModeSchema,
  viewMode: ViewModeSchema,
  miniWidget: z.boolean().default(false),
  closeAction: CloseActionSchema.default('ask')
})
export type AppSettings = z.infer<typeof AppSettingsSchema>

export const AppSettingsPatchSchema = z.object({
  themeMode: ThemeModeSchema.optional(),
  viewMode: ViewModeSchema.optional(),
  miniWidget: z.boolean().optional(),
  closeAction: CloseActionSchema.optional()
})

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'system',
  viewMode: 'rows',
  miniWidget: false,
  closeAction: 'ask'
}

export type VaultMode = 'password' | 'dpapi'

export type VaultState = 'unlocked' | 'locked' | 'error'

export type VaultErrorCode =
  | 'vault-corrupt'
  | 'vault-read-failed'
  | 'dpapi-unavailable'
  | 'dpapi-failed'

export interface VaultStatus {
  state: VaultState
  mode: VaultMode
  error?: VaultErrorCode
  items?: VaultItemSummary[]
}

export interface BootstrapResult {
  status: VaultStatus
  settings: AppSettings
  vaultPath: string
  version: string
}

export interface OpResult {
  ok: boolean
  error?: string
}

export interface SelectFolderResult extends OpResult {
  path?: string
  canceled?: boolean
}

export interface UnlockResult extends OpResult {
  items?: VaultItemSummary[]
}

export interface ItemsResult extends OpResult {
  items?: VaultItemSummary[]
}

export interface GetItemResult extends OpResult {
  item?: VaultItemFull
}

export interface SettingsResult extends OpResult {
  settings?: AppSettings
}

export interface ModeChangeResult extends OpResult {
  mode?: VaultMode
  items?: VaultItemSummary[]
}

export type EffectiveTheme = 'light' | 'dark'

/** Targets the main window can be asked to show (mini widget / tray menu). */
export type NavigateTarget = 'vault' | 'cards' | 'settings'

export const REORDER_ITEM_IDS_MAX = 5000
