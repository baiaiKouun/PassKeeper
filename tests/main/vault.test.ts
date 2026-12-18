import { describe, it, expect } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { VaultData } from '../../src/shared/contracts'
import {
  VaultCryptoError,
  createVaultFile,
  openVaultFile,
  parseVaultFile,
  sealWithExistingKey,
  verifyHeaderPassword,
  type VaultFile
} from '../../src/main/vault/vaultCrypto'
import { VaultService, type DpapiAdapter } from '../../src/main/vault/vaultService'

const fastKdf = { memoryCost: 8192, timeCost: 1, parallelism: 1, hashLength: 32 as const }

const sampleData: VaultData = {
  schemaVersion: 1,
  items: [
    {
      id: 'item-1',
      title: 'GitHub',
      username: 'dev@example.com',
      password: 'S3cret!pass',
      url: 'https://github.com',
      notes: 'note',
      favorite: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }
  ]
}

const fakeDpapi: DpapiAdapter = {
  isAvailable: () => true,
  encrypt: (plain: Buffer) => Buffer.from(plain.map((byte) => byte ^ 0x5a)),
  decrypt: (cipher: Buffer) => Buffer.from(cipher.map((byte) => byte ^ 0x5a))
}

describe('vaultCrypto', () => {
  it('round-trips a password-protected vault and rejects a wrong password', async () => {
    const { file, dek } = await createVaultFile(
      sampleData,
      { mode: 'password', password: 'correct horse battery' },
      { kdfParams: fastKdf }
    )
    expect(dek).toHaveLength(32)
    expect(JSON.stringify(file)).not.toContain('S3cret!pass')
    expect(JSON.stringify(file)).not.toContain('GitHub')

    const parsed = parseVaultFile(JSON.parse(JSON.stringify(file)))
    const opened = await openVaultFile(parsed, { password: 'correct horse battery' })
    expect(opened.data).toEqual(sampleData)
    expect(opened.dek.equals(dek)).toBe(true)
    opened.dek.fill(0)

    await expect(openVaultFile(parsed, { password: 'wrong password' })).rejects.toMatchObject({
      code: 'WRONG_PASSWORD'
    })
    await expect(verifyHeaderPassword(parsed.header, 'correct horse battery')).resolves.toBe(true)
    await expect(verifyHeaderPassword(parsed.header, 'wrong password')).resolves.toBe(false)
  })

  it('detects header and payload tampering', async () => {
    const { file } = await createVaultFile(
      sampleData,
      { mode: 'password', password: 'correct horse battery' },
      { kdfParams: fastKdf }
    )
    const tamperedHeader: VaultFile = JSON.parse(JSON.stringify(file))
    if (tamperedHeader.header.wrappedKey.alg === 'aes-256-gcm') {
      tamperedHeader.header.wrappedKey.nonce = Buffer.alloc(12, 1).toString('base64')
    }
    await expect(
      openVaultFile(tamperedHeader, { password: 'correct horse battery' })
    ).rejects.toMatchObject({ code: 'WRONG_PASSWORD' })

    const tamperedPayload: VaultFile = JSON.parse(JSON.stringify(file))
    const bytes = Buffer.from(tamperedPayload.payload.ciphertext, 'base64')
    bytes[0] ^= 0xff
    tamperedPayload.payload.ciphertext = bytes.toString('base64')
    await expect(
      openVaultFile(tamperedPayload, { password: 'correct horse battery' })
    ).rejects.toMatchObject({ code: 'CORRUPT' })
  })

  it('round-trips a DPAPI-protected vault and seals with the same key', async () => {
    const { file, dek } = await createVaultFile(sampleData, {
      mode: 'dpapi',
      encryptDpapi: fakeDpapi.encrypt
    })
    const parsed = parseVaultFile(JSON.parse(JSON.stringify(file)))
    const opened = await openVaultFile(parsed, { decryptDpapi: fakeDpapi.decrypt })
    expect(opened.data).toEqual(sampleData)

    const nextData: VaultData = {
      ...sampleData,
      items: [...sampleData.items, { ...sampleData.items[0], id: 'item-2', favorite: false }]
    }
    const resealed = sealWithExistingKey(nextData, parsed.header, dek)
    const reopened = await openVaultFile(resealed, { decryptDpapi: fakeDpapi.decrypt })
    expect(reopened.data.items).toHaveLength(2)
    reopened.dek.fill(0)
    dek.fill(0)

    await expect(
      openVaultFile(parsed, { decryptDpapi: () => Buffer.from([1, 2, 3]) })
    ).rejects.toMatchObject({
      code: 'DPAPI_FAILED'
    })
  })

  it('rejects encrypted payloads exceeding the reader limit before saving', async () => {
    const protection = { mode: 'dpapi' as const, encryptDpapi: fakeDpapi.encrypt }
    const { file, dek } = await createVaultFile(sampleData, protection)
    const icon = 'data:image/png;base64,' + 'A'.repeat(80_000)
    const oversized: VaultData = {
      schemaVersion: 1,
      items: Array.from({ length: 301 }, (_, i) => ({
        ...sampleData.items[0],
        id: String(i),
        icon
      }))
    }
    try {
      expect(() => sealWithExistingKey(oversized, file.header, dek)).toThrow(VaultCryptoError)
      await expect(createVaultFile(oversized, protection)).rejects.toThrow(VaultCryptoError)
    } finally {
      dek.fill(0)
    }
  })

  it('rejects malformed files as corrupt', () => {
    expect(() => parseVaultFile({ header: {}, payload: {} })).toThrow(VaultCryptoError)
  })
})

describe('VaultService', () => {
  async function makeService() {
    const dir = await fs.mkdtemp(join(tmpdir(), 'passkeeper-test-'))
    const service = new VaultService({
      dataDir: dir,
      version: 'test',
      dpapi: fakeDpapi
    })
    const boot = await service.bootstrap()
    return { dir, service, boot }
  }

  async function cleanup(dir: string, service: VaultService) {
    service.dispose()
    await fs.rm(dir, { recursive: true, force: true })
  }

  it('serializes relocation with writes and keeps subsequent saves in the new directory', async () => {
    const { dir, service } = await makeService()
    const target = join(dir, 'new')
    try {
      const input = { username: '', url: '', notes: '', password: 'test' }
      const results = await Promise.all([
        service.createItem({ ...input, title: 'before' }),
        service.relocate(target, dir),
        service.createItem({ ...input, title: 'after' }),
        service.updateSettings({ themeMode: 'dark' })
      ])
      expect(results.every((result) => result.ok)).toBe(true)
      expect(service.getDataDir()).toBe(target)
      expect(await fs.readdir(dir)).toEqual(expect.arrayContaining(['location.json', 'new']))
      await expect(fs.access(join(dir, 'vault.pkv'))).rejects.toThrow()
      const boot = await service.bootstrap()
      expect(boot.status.items?.map((item) => item.title)).toEqual(['before', 'after'])
      expect(boot.settings.themeMode).toBe('dark')
    } finally {
      await cleanup(dir, service)
    }
  })

  it('persists items, favorites and ordering across restarts', async () => {
    const { dir, service, boot } = await makeService()
    try {
      expect(boot.status.state).toBe('unlocked')
      expect(boot.status.mode).toBe('dpapi')

      const inputBase = { username: '', url: '', notes: '', icon: null }
      const a = await service.createItem({ ...inputBase, title: 'A', password: 'pw-a' })
      const b = await service.createItem({ ...inputBase, title: 'B', password: 'pw-b' })
      const c = await service.createItem({ ...inputBase, title: 'C', password: 'pw-c' })
      expect(a.ok && b.ok && c.ok).toBe(true)
      const ids = (c.ok ? c.items! : []).map((item) => item.id)

      const favB = await service.setFavorite(ids[1], true)
      expect(favB.items?.map((item) => item.title)).toEqual(['B', 'A', 'C'])
      const favC = await service.setFavorite(ids[2], true)
      expect(favC.items?.map((item) => item.title)).toEqual(['C', 'B', 'A'])

      const reordered = await service.reorderItems([ids[2], ids[0], ids[1]])
      expect(reordered.ok).toBe(true)
      expect(reordered.items?.map((item) => item.title)).toEqual(['C', 'A', 'B'])
      const invalid = await service.reorderItems([ids[1]])
      expect(invalid.ok).toBe(false)

      const unfavB = await service.setFavorite(ids[1], false)
      expect(unfavB.items?.map((item) => item.title)).toEqual(['C', 'B', 'A'])

      const raw = await fs.readFile(join(dir, 'vault.pkv'), 'utf8')
      expect(raw).not.toContain('pw-a')
      await expect(fs.access(join(dir, 'vault.pkv.bak'))).rejects.toThrow()

      const restarted = new VaultService({
        dataDir: dir,
        version: 'test',
        dpapi: fakeDpapi
      })
      const bootAgain = await restarted.bootstrap()
      expect(bootAgain.status.state).toBe('unlocked')
      expect(bootAgain.status.items?.map((item) => item.title)).toEqual(['C', 'B', 'A'])
      restarted.dispose()
    } finally {
      await cleanup(dir, service)
    }
  })

  it('requires the login password on startup and keeps data reachable through change and disable', async () => {
    const { dir, service } = await makeService()
    let reopened: VaultService | null = null
    try {
      const created = await service.createItem({
        title: 'Protected',
        username: 'user',
        password: 'pw-protected',
        url: '',
        notes: '',
        icon: null
      })
      expect(created.ok).toBe(true)
      const itemId = created.items?.[0]?.id
      if (!itemId) throw new Error('missing item id')
      const enabled = await service.setMasterPassword('MasterPass#1')
      expect(enabled.ok).toBe(true)
      expect(enabled.mode).toBe('password')
      expect(service.getItem(itemId).ok).toBe(true)
      service.dispose()

      reopened = new VaultService({
        dataDir: dir,
        version: 'test',
        dpapi: fakeDpapi
      })
      const boot = await reopened.bootstrap()
      expect(boot.status.state).toBe('locked')
      expect(boot.status.mode).toBe('password')
      await expect(reopened.unlock('wrong password')).resolves.toMatchObject({
        ok: false,
        error: 'WRONG_PASSWORD'
      })
      const unlocked = await reopened.unlock('MasterPass#1')
      expect(unlocked.ok).toBe(true)
      expect(reopened.getItem(itemId).item?.title).toBe('Protected')

      const changed = await reopened.changePassword('MasterPass#1', 'MasterPass#2')
      expect(changed.ok).toBe(true)
      expect(reopened.getItem(itemId).item?.title).toBe('Protected')

      const disabled = await reopened.disablePassword('MasterPass#2')
      expect(disabled.ok).toBe(true)
      expect(disabled.mode).toBe('dpapi')
      expect(reopened.getItem(itemId).item?.title).toBe('Protected')
    } finally {
      reopened?.dispose()
      await cleanup(dir, service)
    }
  })

  it('reports an error when the vault is corrupted', async () => {
    const { dir, service } = await makeService()
    try {
      await service.createItem({
        title: 'First',
        username: '',
        password: 'p1',
        url: '',
        notes: '',
        icon: null
      })
      service.dispose()

      await fs.writeFile(join(dir, 'vault.pkv'), 'broken')
      const reopened = new VaultService({
        dataDir: dir,
        version: 'test',
        dpapi: fakeDpapi
      })
      const boot = await reopened.bootstrap()
      expect(boot.status.state).toBe('error')
      expect(boot.status.error).toBe('vault-corrupt')
      reopened.dispose()
    } finally {
      await cleanup(dir, service)
    }
  })

  it('persists the mini widget and close action settings and accepts older settings files', async () => {
    const { dir, service } = await makeService()
    let reopened: VaultService | null = null
    try {
      await fs.writeFile(
        join(dir, 'settings.json'),
        JSON.stringify({ themeMode: 'dark', viewMode: 'cards' })
      )
      const migrated = new VaultService({ dataDir: dir, version: 'test', dpapi: fakeDpapi })
      const legacyBoot = await migrated.bootstrap()
      expect(legacyBoot.settings).toEqual({
        themeMode: 'dark',
        viewMode: 'cards',
        miniWidget: false,
        closeAction: 'ask'
      })
      migrated.dispose()

      const off = await service.updateSettings({ themeMode: 'light' })
      expect(off.ok).toBe(true)
      expect(off.settings?.miniWidget).toBe(false)

      const on = await service.updateSettings({ miniWidget: true })
      expect(on.ok).toBe(true)
      expect(on.settings?.miniWidget).toBe(true)

      const closePref = await service.updateSettings({ closeAction: 'tray' })
      expect(closePref.ok).toBe(true)
      expect(closePref.settings?.closeAction).toBe('tray')

      reopened = new VaultService({ dataDir: dir, version: 'test', dpapi: fakeDpapi })
      const boot = await reopened.bootstrap()
      expect(boot.settings.themeMode).toBe('light')
      expect(boot.settings.miniWidget).toBe(true)
      expect(boot.settings.closeAction).toBe('tray')
    } finally {
      reopened?.dispose()
      await cleanup(dir, service)
    }
  })
})
