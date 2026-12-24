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

export const cardKinds = ['储蓄卡', '信用卡', '居民身份证', '其他'] as const
export const cardFinishes = ['银行默认', '金卡', '白金卡', '黑卡'] as const
const CardSchema = z.object({
  finish: z.enum(cardFinishes).optional(),
  kind: z.enum(cardKinds),
  issuer: z.string().trim().min(1).max(60),
  holder: z.string().trim().max(60),
  cvv: z
    .string()
    .regex(/^\d{3}$/)
    .optional(),
  expiry: z.string().trim().max(32)
})
export type CardInfo = z.infer<typeof CardSchema>

export function validCardExpiry(kind: CardInfo['kind'], expiry: string) {
  return (
    !expiry || (kind !== '储蓄卡' && kind !== '信用卡') || /^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)
  )
}

export const VaultItemEditableSchema = z.object({
  title: z.string().trim().min(1, '请输入名称').max(120, '名称过长'),
  card: CardSchema.refine(({ kind, expiry }) => validCardExpiry(kind, expiry)).optional(),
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
  card: CardSchema.extend({
    kind: z.union([
      z.enum(cardKinds),
      z.enum(['会员卡', '自定义卡', '驾驶证', '护照']).transform(() => '其他' as const)
    ])
  }).optional(),
  username: z.string().max(200),
  password: z.string().max(1024),
  url: z.string().max(400),
  notes: z.string().max(2000),
  favorite: z.boolean(),
  copyCount: z.number().int().nonnegative().optional(),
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
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  items: z.array(VaultItemSchema).max(5000)
})

export type VaultData = z.infer<typeof VaultDataSchema>

export interface VaultItemSummary {
  id: string
  title: string
  username: string
  card?: Pick<CardInfo, 'kind' | 'issuer' | 'finish'> & { hasExpiry: boolean; hasCvv: boolean }
  hasPassword: boolean
  favorite: boolean
  copyCount?: number
  icon?: string
}

export function cardNumberText(value: string, kind: CardInfo['kind'], hidden: boolean) {
  const digits = value.replace(/[ -]/g, '')
  if (kind === '居民身份证') {
    return digits
      .replace(/^(\d{6})(\d{8})(\d{3}[0-9Xx])$/, '$1 $2 $3')
      .replace(/^(\d{6})(\d{6})(\d{3})$/, '$1 $2 $3')
  }
  const numeric = /^\d+$/.test(digits)
  const number = numeric ? digits : value
  const suffix = number.length > 4 ? number.slice(-4) : ''
  const text = hidden ? '•'.repeat(number.length - suffix.length) + suffix : number
  if (numeric && (kind === '储蓄卡' || kind === '信用卡') && text.length > 4) {
    const head = text.slice(0, -4)
    const prefix =
      head.length === 15
        ? head.replace(/^(.{6})(.{5})(.{4})$/, '$1 $2 $3')
        : head.replace(/(.{4})(?=.)/g, '$1 ')
    return prefix + ' ' + text.slice(-4)
  }
  return numeric ? text.replace(/(.{4})(?=.)/g, '$1 ') : text
}

export function toItemSummary(item: VaultItemFull): VaultItemSummary {
  const summary: VaultItemSummary = {
    id: item.id,
    title: item.title,
    username: item.card ? cardNumberText(item.username, item.card.kind, true) : item.username,
    hasPassword: item.password.length > 0,
    copyCount: item.copyCount,
    favorite: item.favorite
  }
  if (item.card)
    summary.card = {
      hasExpiry: !!item.card.expiry,
      hasCvv: !!item.card.cvv,
      kind: item.card.kind,
      issuer: item.card.issuer,
      finish: item.card.finish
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
  hideTray: z.boolean().default(false),
  closeAction: CloseActionSchema.default('ask')
})
export type AppSettings = z.infer<typeof AppSettingsSchema>

export const AppSettingsPatchSchema = z.object({
  themeMode: ThemeModeSchema.optional(),
  viewMode: ViewModeSchema.optional(),
  miniWidget: z.boolean().optional(),
  hideTray: z.boolean().optional(),
  closeAction: CloseActionSchema.optional()
})

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'system',
  viewMode: 'rows',
  miniWidget: false,
  hideTray: false,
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

export type NavigateTarget = 'vault' | 'cards' | 'settings'
