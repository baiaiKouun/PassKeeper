import { describe, it, expect } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { relocateData, resolveDataDir } from '../../src/main/vault/dataLocation'

async function makeTempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(join(tmpdir(), prefix))
}

describe('dataLocation', () => {
  it('resolves the anchor directory and follows a valid pointer', async () => {
    const anchor = await makeTempDir('pk-loc-anchor-')
    const custom = await makeTempDir('pk-loc-custom-')
    try {
      await expect(resolveDataDir(anchor)).resolves.toBe(anchor)
      await fs.writeFile(join(anchor, 'location.json'), JSON.stringify({ dataDir: custom }))
      await expect(resolveDataDir(anchor)).resolves.toBe(custom)
      await fs.writeFile(join(anchor, 'location.json'), 'broken')
      await expect(resolveDataDir(anchor)).resolves.toBe(anchor)
    } finally {
      await fs.rm(anchor, { recursive: true, force: true })
      await fs.rm(custom, { recursive: true, force: true })
    }
  })

  it('moves vault and settings, writes the pointer, and can move back to default', async () => {
    const anchor = await makeTempDir('pk-loc-anchor-')
    const target = await makeTempDir('pk-loc-target-')
    try {
      await fs.writeFile(join(anchor, 'vault.pkv'), 'vault-data')
      await fs.writeFile(join(anchor, 'settings.json'), '{"themeMode":"dark","viewMode":"rows"}')

      await expect(relocateData(anchor, target, anchor)).resolves.toEqual({ ok: true })
      await expect(fs.readFile(join(target, 'vault.pkv'), 'utf8')).resolves.toBe('vault-data')
      await expect(fs.readFile(join(target, 'settings.json'), 'utf8')).resolves.toContain('dark')
      await expect(fs.access(join(anchor, 'vault.pkv'))).rejects.toThrow()
      await expect(resolveDataDir(anchor)).resolves.toBe(target)

      // Move back to the anchor directory, which clears the pointer file.
      await expect(relocateData(target, anchor, anchor)).resolves.toEqual({ ok: true })
      await expect(fs.readFile(join(anchor, 'vault.pkv'), 'utf8')).resolves.toBe('vault-data')
      await expect(resolveDataDir(anchor)).resolves.toBe(anchor)
      await expect(fs.access(join(anchor, 'location.json'))).rejects.toThrow()
    } finally {
      await fs.rm(anchor, { recursive: true, force: true })
      await fs.rm(target, { recursive: true, force: true })
    }
  })

  it('keeps the active directory when the source vault is missing', async () => {
    const anchor = await makeTempDir('pk-loc-anchor-')
    const target = join(anchor, 'target')
    try {
      await fs.writeFile(join(anchor, 'settings.json'), '{}')
      await expect(relocateData(anchor, target, anchor)).resolves.toEqual({
        ok: false,
        error: 'MOVE_FAILED'
      })
      expect(await resolveDataDir(anchor)).toBe(anchor)
      expect(await fs.readFile(join(anchor, 'settings.json'), 'utf8')).toBe('{}')
      expect(await fs.readdir(target)).toEqual([])
    } finally {
      await fs.rm(anchor, { recursive: true, force: true })
    }
  })

  it('rejects the current directory and folders that already contain data', async () => {
    const anchor = await makeTempDir('pk-loc-anchor-')
    const target = await makeTempDir('pk-loc-target-')
    try {
      await fs.writeFile(join(anchor, 'vault.pkv'), 'vault-data')
      await fs.writeFile(join(target, 'vault.pkv'), 'other-vault')

      await expect(relocateData(anchor, anchor, anchor)).resolves.toEqual({
        ok: false,
        error: 'SAME_LOCATION'
      })
      await expect(relocateData(anchor, target, anchor)).resolves.toEqual({
        ok: false,
        error: 'TARGET_OCCUPIED'
      })
      await expect(fs.readFile(join(anchor, 'vault.pkv'), 'utf8')).resolves.toBe('vault-data')
      await expect(fs.readFile(join(target, 'vault.pkv'), 'utf8')).resolves.toBe('other-vault')
    } finally {
      await fs.rm(anchor, { recursive: true, force: true })
      await fs.rm(target, { recursive: true, force: true })
    }
  })
})
