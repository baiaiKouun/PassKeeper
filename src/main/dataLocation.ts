import { promises as fs } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { pathExists, writeAtomic } from './fileStorage'

const LOCATION_FILE = 'location.json'
const DATA_FILES = ['vault.pkv', 'settings.json'] as const

export type RelocateError = 'SAME_LOCATION' | 'TARGET_OCCUPIED' | 'MOVE_FAILED'

export type RelocateResult = { ok: true } | { ok: false; error: RelocateError }

function samePath(left: string, right: string): boolean {
  const a = resolve(left)
  const b = resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/**
 * Resolves the active data directory. `anchorDir` always stays at the default
 * location and holds a tiny `location.json` pointer when data lives elsewhere.
 */
export async function resolveDataDir(anchorDir: string): Promise<string> {
  try {
    const raw = await fs.readFile(join(anchorDir, LOCATION_FILE), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      const dataDir = (parsed as { dataDir?: unknown }).dataDir
      if (
        typeof dataDir === 'string' &&
        dataDir.length > 0 &&
        dataDir.length <= 1024 &&
        isAbsolute(dataDir)
      ) {
        return resolve(dataDir)
      }
    }
  } catch {
    // Missing or invalid pointer: keep using the anchor directory.
  }
  return anchorDir
}

/**
 * Moves the vault and settings to `targetDir`, updates the pointer, then
 * removes the old copies. The pointer is written before deleting the old
 * files so an interruption never leaves the app without a vault.
 */
export async function relocateData(
  currentDir: string,
  targetDir: string,
  anchorDir: string
): Promise<RelocateResult> {
  const source = resolve(currentDir)
  const target = resolve(targetDir)
  const anchor = resolve(anchorDir)

  if (samePath(source, target)) return { ok: false, error: 'SAME_LOCATION' }

  const copied: string[] = []
  const cleanupCopies = async () => {
    await Promise.all(copied.map((file) => fs.rm(file, { force: true }).catch(() => undefined)))
  }

  try {
    await fs.mkdir(target, { recursive: true })

    for (const name of DATA_FILES) {
      const src = join(source, name)
      const dest = join(target, name)
      if (await pathExists(dest)) {
        await cleanupCopies()
        return { ok: false, error: 'TARGET_OCCUPIED' }
      }
      if (name === 'settings.json' && !(await pathExists(src))) continue
      await writeAtomic(dest, await fs.readFile(src))
      copied.push(dest)
    }

    if (samePath(target, anchor)) {
      await fs.rm(join(anchor, LOCATION_FILE), { force: true })
    } else {
      await fs.mkdir(anchor, { recursive: true })
      await writeAtomic(join(anchor, LOCATION_FILE), JSON.stringify({ dataDir: target }))
    }

    for (const dest of copied) {
      await fs.rm(join(source, basename(dest)), { force: true }).catch(() => undefined)
    }

    return { ok: true }
  } catch {
    await cleanupCopies()
    return { ok: false, error: 'MOVE_FAILED' }
  }
}
