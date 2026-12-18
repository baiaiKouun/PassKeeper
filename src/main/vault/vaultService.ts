import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { join, resolve } from 'node:path'
import { relocateData, type RelocateResult } from './dataLocation'
import { pathExists, writeAtomic } from './fileStorage'
import {
  AppSettingsPatchSchema,
  AppSettingsSchema,
  DEFAULT_SETTINGS,
  MasterPasswordSchema,
  REORDER_ITEM_IDS_MAX,
  VaultItemEditableSchema,
  toItemSummary,
  type AppSettings,
  type BootstrapResult,
  type GetItemResult,
  type ItemsResult,
  type ModeChangeResult,
  type SettingsResult,
  type UnlockResult,
  type VaultData,
  type VaultErrorCode,
  type VaultItemFull,
  type VaultItemSummary,
  type VaultMode,
  type VaultStatus
} from '../../shared/contracts'
import {
  VaultCryptoError,
  createVaultFile,
  openVaultFile,
  parseVaultFile,
  sealWithExistingKey,
  verifyHeaderPassword,
  type VaultFile,
  type VaultProtection,
  type VaultHeader
} from './vaultCrypto'

export interface DpapiAdapter {
  isAvailable: () => boolean | Promise<boolean>
  encrypt: (plain: Buffer) => Buffer | Promise<Buffer>
  decrypt: (cipher: Buffer) => Buffer | Promise<Buffer>
}

export interface VaultServiceOptions {
  dataDir: string
  version: string
  dpapi: DpapiAdapter
}

export class VaultService {
  private dataDir: string
  private readonly version: string
  private readonly dpapi: DpapiAdapter

  private settings: AppSettings = { ...DEFAULT_SETTINGS }
  private mode: VaultMode | null = null
  private header: VaultHeader | null = null
  private dek: Buffer | null = null
  private data: VaultData | null = null
  private locked = true
  private chain: Promise<unknown> = Promise.resolve()

  constructor(options: VaultServiceOptions) {
    this.dataDir = options.dataDir
    this.version = options.version
    this.dpapi = options.dpapi
  }

  getDataDir(): string {
    return this.dataDir
  }

  private get vaultPath(): string {
    return join(this.dataDir, 'vault.pkv')
  }

  private get settingsPath(): string {
    return join(this.dataDir, 'settings.json')
  }

  relocate(targetDir: string, anchorDir: string): Promise<RelocateResult> {
    return this.runExclusive(async () => {
      const result = await relocateData(this.dataDir, targetDir, anchorDir)
      if (result.ok) this.dataDir = resolve(targetDir)
      return result
    })
  }

  dispose(): void {
    this.clearMemory()
  }

  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task)
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private clearMemory(): void {
    this.clearKeyOnly()
    this.data = null
    this.header = null
  }

  private clearKeyOnly(): void {
    if (this.dek) {
      this.dek.fill(0)
      this.dek = null
    }
  }

  private async atomicWriteVault(content: string): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true })
    await writeAtomic(this.vaultPath, content)
  }

  private async replaceVault(data: VaultData, protection: VaultProtection): Promise<void> {
    const { file, dek } = await createVaultFile(data, protection)
    try {
      await this.atomicWriteVault(JSON.stringify(file))
    } catch (error) {
      dek.fill(0)
      throw error
    }
    this.clearKeyOnly()
    this.dek = dek
    this.header = file.header
    this.mode = file.header.keyProtection
    this.data = data
    this.locked = false
  }

  private async loadSettings(): Promise<AppSettings> {
    try {
      const raw = await fs.readFile(this.settingsPath, 'utf8')
      const parsed = AppSettingsSchema.safeParse(JSON.parse(raw))
      if (parsed.success) return parsed.data
    } catch {
      // Ignore missing or corrupt settings and fall back to defaults.
    }
    return { ...DEFAULT_SETTINGS }
  }

  private async saveSettings(next: AppSettings): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true })
    await writeAtomic(this.settingsPath, JSON.stringify(next))
  }

  private async readVaultFile(): Promise<VaultFile> {
    const raw = await fs.readFile(this.vaultPath, 'utf8')
    let json: unknown
    try {
      json = JSON.parse(raw)
    } catch {
      throw new VaultCryptoError('CORRUPT')
    }
    return parseVaultFile(json)
  }

  private makeBootstrapResult(status: VaultStatus): BootstrapResult {
    return {
      status,
      settings: this.settings,
      vaultPath: this.vaultPath,
      version: this.version
    }
  }

  private errorStatus(mode: VaultMode, error: VaultErrorCode): VaultStatus {
    return { state: 'error', mode, error }
  }

  private unlockedStatus(): VaultStatus {
    if (!this.mode || !this.data) throw new Error('vault not loaded')
    return { state: 'unlocked', mode: this.mode, items: this.listSummaries() }
  }

  private listSummaries(): VaultItemSummary[] {
    return (this.data?.items ?? []).map(toItemSummary)
  }

  private ensureUnlocked(): boolean {
    return !this.locked && this.mode !== null && this.data !== null && this.dek !== null
  }

  async bootstrap(): Promise<BootstrapResult> {
    return this.runExclusive(async () => {
      await fs.mkdir(this.dataDir, { recursive: true })
      this.settings = await this.loadSettings()
      this.clearMemory()
      this.locked = true
      this.mode = null

      const status = await this.loadInitialStatus()
      return this.makeBootstrapResult(status)
    })
  }

  private async loadInitialStatus(): Promise<VaultStatus> {
    let vaultExists: boolean
    try {
      vaultExists = await pathExists(this.vaultPath)
    } catch {
      return this.errorStatus('dpapi', 'vault-read-failed')
    }

    if (!vaultExists) {
      if (!(await this.dpapi.isAvailable())) {
        return this.errorStatus('dpapi', 'dpapi-unavailable')
      }
      try {
        const emptyData: VaultData = { schemaVersion: 1, items: [] }
        await this.replaceVault(emptyData, {
          mode: 'dpapi',
          encryptDpapi: this.dpapi.encrypt
        })
        return this.unlockedStatus()
      } catch {
        return this.errorStatus('dpapi', 'dpapi-failed')
      }
    }

    let file: VaultFile
    try {
      file = await this.readVaultFile()
    } catch (error) {
      if (error instanceof VaultCryptoError && error.code === 'CORRUPT') {
        return this.errorStatus('dpapi', 'vault-corrupt')
      }
      return this.errorStatus('dpapi', 'vault-read-failed')
    }

    const mode: VaultMode = file.header.keyProtection
    this.mode = mode
    this.header = file.header

    if (mode === 'password') {
      return { state: 'locked', mode }
    }

    if (!(await this.dpapi.isAvailable())) {
      return this.errorStatus('dpapi', 'dpapi-unavailable')
    }
    try {
      const opened = await openVaultFile(file, { decryptDpapi: this.dpapi.decrypt })
      this.dek = opened.dek
      this.data = opened.data
      this.locked = false
      return this.unlockedStatus()
    } catch (error) {
      if (error instanceof VaultCryptoError && error.code === 'DPAPI_FAILED') {
        return this.errorStatus('dpapi', 'dpapi-failed')
      }
      return this.errorStatus('dpapi', 'vault-corrupt')
    }
  }

  async unlock(password: unknown): Promise<UnlockResult> {
    return this.runExclusive(async () => {
      if (typeof password !== 'string' || password.length === 0 || password.length > 256) {
        return { ok: false, error: 'WRONG_PASSWORD' }
      }
      if (this.mode === 'password' && !this.locked && this.data) {
        return { ok: true, items: this.listSummaries() }
      }
      if (this.mode !== 'password') return { ok: false, error: 'LOCKED' }
      try {
        const file = await this.readVaultFile()
        if (file.header.keyProtection !== 'password') return { ok: false, error: 'CORRUPT' }
        const opened = await openVaultFile(file, { password })
        this.header = file.header
        this.dek = opened.dek
        this.data = opened.data
        this.locked = false
        return { ok: true, items: this.listSummaries() }
      } catch (error) {
        if (error instanceof VaultCryptoError && error.code === 'WRONG_PASSWORD') {
          return { ok: false, error: 'WRONG_PASSWORD' }
        }
        return { ok: false, error: 'CORRUPT' }
      }
    })
  }

  private async persist(nextData: VaultData): Promise<void> {
    if (!this.header || !this.dek) throw new Error('vault not loaded')
    const file = sealWithExistingKey(nextData, this.header, this.dek)
    await this.atomicWriteVault(JSON.stringify(file))
    this.data = nextData
  }

  private cloneData(): VaultData | null {
    if (!this.data) return null
    return structuredClone(this.data)
  }

  getItem(id: unknown): GetItemResult {
    if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) {
      return { ok: false, error: 'INVALID_INPUT' }
    }
    const item = this.data?.items.find((candidate) => candidate.id === id)
    if (!item) return { ok: false, error: 'NOT_FOUND' }
    return { ok: true, item: structuredClone(item) }
  }

  getPasswordForCopy(id: unknown): { ok: true; password: string } | { ok: false; error: string } {
    if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) {
      return { ok: false, error: 'INVALID_INPUT' }
    }
    const item = this.data?.items.find((candidate) => candidate.id === id)
    if (!item) return { ok: false, error: 'NOT_FOUND' }
    return { ok: true, password: item.password }
  }

  async createItem(input: unknown): Promise<ItemsResult> {
    return this.runExclusive(async () => {
      if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
      const parsed = VaultItemEditableSchema.safeParse(input)
      if (!parsed.success) return { ok: false, error: 'INVALID_INPUT' }
      const next = this.cloneData()
      if (!next) return { ok: false, error: 'LOCKED' }
      const now = new Date().toISOString()
      const item: VaultItemFull = {
        id: randomUUID(),
        title: parsed.data.title,
        username: parsed.data.username,
        password: parsed.data.password,
        url: parsed.data.url,
        notes: parsed.data.notes,
        favorite: false,
        createdAt: now,
        updatedAt: now
      }
      if (typeof parsed.data.icon === 'string') item.icon = parsed.data.icon
      next.items.push(item)
      try {
        await this.persist(next)
        return { ok: true, items: this.listSummaries() }
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
    })
  }

  async updateItem(id: unknown, input: unknown): Promise<ItemsResult> {
    return this.runExclusive(async () => {
      if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
      if (typeof id !== 'string') return { ok: false, error: 'INVALID_INPUT' }
      const parsed = VaultItemEditableSchema.safeParse(input)
      if (!parsed.success) return { ok: false, error: 'INVALID_INPUT' }
      const next = this.cloneData()
      if (!next) return { ok: false, error: 'LOCKED' }
      const target = next.items.find((item) => item.id === id)
      if (!target) return { ok: false, error: 'NOT_FOUND' }
      target.title = parsed.data.title
      target.username = parsed.data.username
      target.password = parsed.data.password
      target.url = parsed.data.url
      target.notes = parsed.data.notes
      if (parsed.data.icon === null) {
        delete target.icon
      } else if (typeof parsed.data.icon === 'string') {
        target.icon = parsed.data.icon
      }
      target.updatedAt = new Date().toISOString()
      try {
        await this.persist(next)
        return { ok: true, items: this.listSummaries() }
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
    })
  }

  async removeItem(id: unknown): Promise<ItemsResult> {
    return this.runExclusive(async () => {
      if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
      if (typeof id !== 'string') return { ok: false, error: 'INVALID_INPUT' }
      const next = this.cloneData()
      if (!next) return { ok: false, error: 'LOCKED' }
      const index = next.items.findIndex((item) => item.id === id)
      if (index < 0) return { ok: false, error: 'NOT_FOUND' }
      next.items.splice(index, 1)
      try {
        await this.persist(next)
        return { ok: true, items: this.listSummaries() }
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
    })
  }

  async setFavorite(id: unknown, favorite: unknown): Promise<ItemsResult> {
    return this.runExclusive(async () => {
      if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
      if (typeof id !== 'string' || typeof favorite !== 'boolean') {
        return { ok: false, error: 'INVALID_INPUT' }
      }
      const next = this.cloneData()
      if (!next) return { ok: false, error: 'LOCKED' }
      const index = next.items.findIndex((item) => item.id === id)
      if (index < 0) return { ok: false, error: 'NOT_FOUND' }
      const item = next.items[index]
      if (item.favorite === favorite) {
        return { ok: true, items: this.listSummaries() }
      }
      next.items.splice(index, 1)
      item.favorite = favorite
      item.updatedAt = new Date().toISOString()
      if (favorite) {
        next.items.unshift(item)
      } else {
        const firstOther = next.items.findIndex((candidate) => !candidate.favorite)
        if (firstOther < 0) next.items.push(item)
        else next.items.splice(firstOther, 0, item)
      }
      try {
        await this.persist(next)
        return { ok: true, items: this.listSummaries() }
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
    })
  }

  async reorderItems(orderedIds: unknown): Promise<ItemsResult> {
    return this.runExclusive(async () => {
      if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
      if (
        !Array.isArray(orderedIds) ||
        orderedIds.length > REORDER_ITEM_IDS_MAX ||
        !orderedIds.every(
          (value) => typeof value === 'string' && value.length > 0 && value.length <= 64
        )
      ) {
        return { ok: false, error: 'INVALID_INPUT' }
      }
      const ids = orderedIds as string[]
      if (new Set(ids).size !== ids.length) return { ok: false, error: 'INVALID_INPUT' }
      const next = this.cloneData()
      if (!next) return { ok: false, error: 'LOCKED' }
      if (next.items.length !== ids.length) return { ok: false, error: 'INVALID_IDS' }
      const byId = new Map(next.items.map((item) => [item.id, item]))
      const reordered: VaultItemFull[] = []
      for (const id of ids) {
        const item = byId.get(id)
        if (!item) return { ok: false, error: 'INVALID_IDS' }
        reordered.push(item)
      }
      next.items = reordered

      try {
        await this.persist(next)
        return { ok: true, items: this.listSummaries() }
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
    })
  }

  private async verifyCurrentPassword(currentPassword: string): Promise<boolean> {
    if (!this.header || this.mode !== 'password') return false
    return verifyHeaderPassword(this.header, currentPassword)
  }

  async setMasterPassword(password: unknown): Promise<ModeChangeResult> {
    return this.runExclusive(async () => {
      if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
      if (this.mode !== 'dpapi') return { ok: false, error: 'UNSUPPORTED' }
      const parsed = MasterPasswordSchema.safeParse(password)
      if (!parsed.success) return { ok: false, error: 'INVALID_PASSWORD' }
      if (!this.data) return { ok: false, error: 'LOCKED' }
      try {
        await this.replaceVault(this.data, {
          mode: 'password',
          password: parsed.data
        })
        return { ok: true, mode: 'password', items: this.listSummaries() }
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
    })
  }

  async disablePassword(currentPassword: unknown): Promise<ModeChangeResult> {
    return this.runExclusive(async () => {
      if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
      if (this.mode !== 'password') return { ok: false, error: 'UNSUPPORTED' }
      if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
        return { ok: false, error: 'WRONG_PASSWORD' }
      }
      const verified = await this.verifyCurrentPassword(currentPassword)
      if (!verified) return { ok: false, error: 'WRONG_PASSWORD' }
      if (!(await this.dpapi.isAvailable())) return { ok: false, error: 'DPAPI_UNAVAILABLE' }
      if (!this.data) return { ok: false, error: 'LOCKED' }
      try {
        await this.replaceVault(this.data, {
          mode: 'dpapi',
          encryptDpapi: this.dpapi.encrypt
        })
        return { ok: true, mode: 'dpapi', items: this.listSummaries() }
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
    })
  }

  async changePassword(currentPassword: unknown, nextPassword: unknown): Promise<ModeChangeResult> {
    return this.runExclusive(async () => {
      if (!this.ensureUnlocked()) return { ok: false, error: 'LOCKED' }
      if (this.mode !== 'password') return { ok: false, error: 'UNSUPPORTED' }
      if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
        return { ok: false, error: 'WRONG_PASSWORD' }
      }
      const parsed = MasterPasswordSchema.safeParse(nextPassword)
      if (!parsed.success) return { ok: false, error: 'INVALID_PASSWORD' }
      const verified = await this.verifyCurrentPassword(currentPassword)
      if (!verified) return { ok: false, error: 'WRONG_PASSWORD' }
      if (!this.data) return { ok: false, error: 'LOCKED' }
      try {
        await this.replaceVault(this.data, {
          mode: 'password',
          password: parsed.data
        })
        return { ok: true, mode: 'password', items: this.listSummaries() }
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
    })
  }

  async updateSettings(patch: unknown): Promise<SettingsResult> {
    return this.runExclusive(async () => {
      const parsed = AppSettingsPatchSchema.safeParse(patch)
      if (!parsed.success) return { ok: false, error: 'INVALID_INPUT' }
      const next: AppSettings = { ...this.settings, ...parsed.data }
      try {
        await this.saveSettings(next)
      } catch {
        return { ok: false, error: 'SAVE_FAILED' }
      }
      this.settings = next
      return { ok: true, settings: next }
    })
  }
}
