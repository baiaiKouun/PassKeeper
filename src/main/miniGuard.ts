import { app } from 'electron'
import { createRequire } from 'node:module'
import { join } from 'node:path'

/** Native module loaded from `native/mini-guard` (or `resources/mini-guard.node` when packaged). */
export interface MiniGuardAddon {
  /** 0 = clear, 1 = another app is fullscreen in the foreground, 2 = covered by a foreign window. */
  probe: (
    hwnd: Buffer,
    xRatio: number,
    yRatio: number,
    widthRatio: number,
    heightRatio: number
  ) => number
  /** Samples the press point in physical screen pixels; `false` clears it. */
  setPressing: (hwnd: Buffer, pressing: boolean) => void
  /** Runs the native Windows move loop until the mouse is released. Blocks the caller. */
  beginMove: (hwnd: Buffer) => boolean
  /** Forces a popup window to the foreground; returns whether it succeeded. */
  focusWindow?: (hwnd: Buffer) => boolean
}

let cached: MiniGuardAddon | null | undefined

function addonPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'mini-guard.node')
    : join(app.getAppPath(), 'native', 'mini-guard', 'build', 'Release', 'mini-guard.node')
}

/**
 * Loaded lazily; returns null when the native module has not been built for
 * this checkout so the app still starts (drag and auto-hide stay inactive until
 * `npm run build:native` has produced the binary).
 */
export function getMiniGuard(): MiniGuardAddon | null {
  if (cached !== undefined) return cached
  try {
    const nativeRequire = createRequire(join(app.getAppPath(), 'package.json'))
    const loaded: unknown = nativeRequire(addonPath())
    if (
      loaded &&
      typeof loaded === 'object' &&
      typeof (loaded as MiniGuardAddon).probe === 'function' &&
      typeof (loaded as MiniGuardAddon).setPressing === 'function' &&
      typeof (loaded as MiniGuardAddon).beginMove === 'function'
    ) {
      cached = loaded as MiniGuardAddon
    } else {
      cached = null
    }
  } catch {
    cached = null
  }
  return cached
}
