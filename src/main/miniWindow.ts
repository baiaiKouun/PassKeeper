import { app, BrowserWindow, screen, type WebContents } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EffectiveTheme } from '../shared/contracts'
import type { MiniRect } from '../shared/miniApi'
import { getMiniGuard } from './miniGuard'

/** Window geometry (DIP): capsule 48/136 x 48 plus 14px transparent padding for the shadow. */
const WINDOW_WIDTH = 164
const WINDOW_HEIGHT = 76
// Windows' default timer granularity (~15.6ms) rounds a 16ms interval up to
// ~31ms on some ticks; polling at 8ms lands on every tick instead, so
// click-through toggling stays responsive without extra cost.
const POINTER_POLL_MS = 8
// How often the native guard checks for a foreground fullscreen app or a
// foreign window covering the capsule. Cheap synchronous Win32 queries.
const GUARD_POLL_MS = 300
const POSITION_FILE = 'mini-window.json'

interface Point {
  x: number
  y: number
}

interface DisplayBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/**
 * Owns the optional desktop mini widget.
 *
 * A fixed-size transparent always-on-top window (164x76 DIP): expanding and
 * collapsing the capsule is a pure CSS animation, so the native window never
 * resizes. Dragging is handed to the native Windows move loop through
 * `mini-guard.node`, which keeps the grabbed spot under the cursor at native
 * smoothness (including across displays with different DPI scaling).
 *
 * Clicks pass through the transparent padding: the renderer reports the visible
 * capsule rect and the main process polls the cursor to toggle
 * setIgnoreMouseEvents. Expanding and collapsing are driven only by clicking
 * the mark (or opening a target), never by the pointer leaving the capsule.
 *
 * While another application runs fullscreen on the widget's own screen
 * (overlapping its capsule) or a foreign window covers the capsule, the widget
 * hides itself and restores when the obstruction is gone (state, position and
 * expanded flag are preserved). Fullscreen apps on other monitors never hide
 * it.
 */
export class MiniWindowManager {
  private window: BrowserWindow | null = null
  private hwnd: Buffer | null = null
  private theme: EffectiveTheme = 'light'
  private visible = false
  private expanded = false
  private pressing = false
  private dragging = false
  private suppressed = false
  private readyToShow = false
  private windowPos: Point = { x: 0, y: 0 }
  private pillRect: MiniRect | null = null
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private guardTimer: ReturnType<typeof setInterval> | null = null
  private mouseIgnored = true
  private displayBounds: DisplayBounds | null = null

  constructor() {
    this.refreshDisplayBounds()
    screen.on('display-added', this.handleDisplayChange)
    screen.on('display-removed', this.handleDisplayChange)
    screen.on('display-metrics-changed', this.handleDisplayChange)
  }

  sync(visible: boolean): void {
    this.visible = visible
    if (!visible) {
      this.stopPolling()
      this.stopGuard()
      this.pressing = false
      this.dragging = false
      this.suppressed = false
      this.expanded = false
      this.nativePressing(false)
      const win = this.window
      if (win && !win.isDestroyed()) {
        if (win.isVisible()) win.hide()
        this.applyMouseIgnore(true)
        this.sendExpanded()
      }
      return
    }
    if (!this.window || this.window.isDestroyed()) {
      this.expanded = false
      this.pressing = false
      this.dragging = false
      this.suppressed = false
      this.createWindow()
      this.startPolling()
      this.startGuard()
      return
    }
    this.showIfAllowed()
    this.sendExpanded()
    this.startPolling()
    this.startGuard()
    this.checkVisibilityGuard()
  }

  setTheme(theme: EffectiveTheme): void {
    this.theme = theme
    this.sendTheme()
  }

  setExpanded(expanded: boolean): void {
    if (this.expanded === expanded) return
    this.expanded = expanded
    this.sendExpanded()
  }

  /**
   * Keeps the window interactive for the whole pointer press and records the
   * press point in the native module (physical screen pixels) so the upcoming
   * native move anchors to the grabbed spot.
   */
  setPressing(pressing: boolean): void {
    this.pressing = pressing
    if (pressing) this.applyMouseIgnore(false)
    this.nativePressing(pressing)
  }

  /**
   * Runs the native Windows move loop. Blocks the main thread until the user
   * releases the mouse; Electron's window bounds are updated by the loop, then
   * the final position is clamped, persisted and the renderer is told the drag
   * ended. When the native module is missing the drag simply ends immediately.
   */
  startNativeDrag(): void {
    const win = this.window
    if (!win || win.isDestroyed() || this.dragging) return
    if (!this.visible || this.suppressed || !this.pressing || !this.hwnd) {
      this.finishNativeDrag()
      return
    }
    const guard = getMiniGuard()
    if (!guard) {
      this.finishNativeDrag()
      return
    }
    this.dragging = true
    this.stopPolling()
    this.applyMouseIgnore(false)
    try {
      guard.beginMove(this.hwnd)
    } catch {
      // Treat native failures like an ended drag; state is still reset below.
    }
    this.dragging = false
    this.pressing = false
    this.nativePressing(false)
    const bounds = win.getBounds()
    this.applyPosition({ x: bounds.x, y: bounds.y })
    this.savePosition()
    if (this.visible && !this.suppressed) {
      this.startPolling()
      this.checkVisibilityGuard()
    }
    this.sendDragEnded()
  }

  setPillRect(rect: MiniRect): void {
    this.pillRect = rect
  }

  ownsWebContents(contents: WebContents): boolean {
    return (
      this.window !== null &&
      !this.window.isDestroyed() &&
      this.window.webContents === contents
    )
  }

  dispose(): void {
    this.stopPolling()
    this.stopGuard()
    this.nativePressing(false)
    screen.removeListener('display-added', this.handleDisplayChange)
    screen.removeListener('display-removed', this.handleDisplayChange)
    screen.removeListener('display-metrics-changed', this.handleDisplayChange)
    this.destroy()
  }

  private finishNativeDrag(): void {
    this.pressing = false
    this.nativePressing(false)
    if (this.visible) this.startPolling()
    this.sendDragEnded()
  }

  private nativePressing(pressing: boolean): void {
    const guard = getMiniGuard()
    const win = this.window
    if (!guard || !this.hwnd || !win || win.isDestroyed()) return
    try {
      guard.setPressing(this.hwnd, pressing)
    } catch {
      // Ignore native failures; drag will fall back to the current cursor.
    }
  }

  /**
   * Shows the widget once the page has painted its first frame and the
   * visibility guard allows it. `ready-to-show` is the only show gate:
   * `webContents.isLoading()` stays true through `did-finish-load` (it clears
   * on `did-stop-loading`), so deferring on it can leave the widget hidden
   * forever when `ready-to-show` arrives before `did-finish-load`.
   */
  private showIfAllowed(): void {
    const win = this.window
    if (!win || win.isDestroyed() || !this.visible || this.suppressed) return
    if (!this.readyToShow || win.isVisible()) return
    win.showInactive()
  }

  private startPolling(): void {
    if (this.pollTimer !== null) return
    this.pollTimer = setInterval(() => this.updatePointerState(), POINTER_POLL_MS)
  }

  private stopPolling(): void {
    if (this.pollTimer === null) return
    clearInterval(this.pollTimer)
    this.pollTimer = null
  }

  private startGuard(): void {
    if (this.guardTimer !== null) return
    this.guardTimer = setInterval(() => this.checkVisibilityGuard(), GUARD_POLL_MS)
    this.checkVisibilityGuard()
  }

  private stopGuard(): void {
    if (this.guardTimer === null) return
    clearInterval(this.guardTimer)
    this.guardTimer = null
  }

  private checkVisibilityGuard(): void {
    if (!this.visible || this.dragging || this.pressing) return
    const win = this.window
    const hwnd = this.hwnd
    if (!win || win.isDestroyed() || !hwnd) return
    const guard = getMiniGuard()
    if (!guard) return
    const rect = this.pillRect ?? {
      x: 0,
      y: 0,
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT
    }
    let state = 0
    try {
      state = guard.probe(
        hwnd,
        rect.x / WINDOW_WIDTH,
        rect.y / WINDOW_HEIGHT,
        rect.width / WINDOW_WIDTH,
        rect.height / WINDOW_HEIGHT
      )
    } catch {
      return
    }
    // Do not gate on webContents.isLoading(): it stays true during
    // did-finish-load, so a `ready-to-show` that fires before the load
    // completes would otherwise never get a second chance to show.
    this.setSuppressed(state !== 0)
  }

  /** Hides (and later restores) the window without touching settings or state. */
  private setSuppressed(hidden: boolean): void {
    if (this.suppressed === hidden) return
    const win = this.window
    if (!win || win.isDestroyed()) return
    this.suppressed = hidden
    if (hidden) {
      this.stopPolling()
      this.applyMouseIgnore(true)
      if (win.isVisible()) win.hide()
      return
    }
    if (!this.visible) return
    this.showIfAllowed()
    this.startPolling()
  }

  private applyPosition(position: Point): void {
    const win = this.window
    if (!win || win.isDestroyed()) return
    const next = this.clampToDisplays(position)
    if (next.x === this.windowPos.x && next.y === this.windowPos.y) return
    this.windowPos = next
    win.setBounds(
      { x: next.x, y: next.y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT },
      false
    )
  }

  private refreshDisplayBounds(): void {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const display of screen.getAllDisplays()) {
      minX = Math.min(minX, display.bounds.x)
      minY = Math.min(minY, display.bounds.y)
      maxX = Math.max(maxX, display.bounds.x + display.bounds.width)
      maxY = Math.max(maxY, display.bounds.y + display.bounds.height)
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return
    this.displayBounds = { minX, minY, maxX, maxY }
  }

  private clampToDisplays(position: Point): Point {
    let bounds = this.displayBounds
    if (!bounds) {
      this.refreshDisplayBounds()
      bounds = this.displayBounds
    }
    if (!bounds) return position
    const maxPosX = Math.max(bounds.minX, bounds.maxX - WINDOW_WIDTH)
    const maxPosY = Math.max(bounds.minY, bounds.maxY - WINDOW_HEIGHT)
    return {
      x: Math.round(Math.min(Math.max(position.x, bounds.minX), maxPosX)),
      y: Math.round(Math.min(Math.max(position.y, bounds.minY), maxPosY))
    }
  }

  private defaultPosition(): Point {
    const area = screen.getPrimaryDisplay().workArea
    return this.clampToDisplays({
      x: area.x + area.width - WINDOW_WIDTH,
      y: area.y + Math.round((area.height - WINDOW_HEIGHT) / 2)
    })
  }

  private positionFile(): string {
    return join(app.getPath('userData'), POSITION_FILE)
  }

  private loadSavedPosition(): Point | null {
    try {
      const data: unknown = JSON.parse(readFileSync(this.positionFile(), 'utf8'))
      if (data && typeof data === 'object') {
        const { x, y } = data as Record<string, unknown>
        if (
          typeof x === 'number' &&
          typeof y === 'number' &&
          Number.isFinite(x) &&
          Number.isFinite(y)
        ) {
          return { x, y }
        }
      }
    } catch {
      // Ignore missing or corrupt position file.
    }
    return null
  }

  private savePosition(): void {
    try {
      writeFileSync(this.positionFile(), JSON.stringify(this.windowPos))
    } catch {
      // Ignore write failures; position is a convenience.
    }
  }

  private applyMouseIgnore(ignore: boolean): void {
    if (this.mouseIgnored === ignore) return
    const win = this.window
    if (!win || win.isDestroyed()) return
    this.mouseIgnored = ignore
    win.setIgnoreMouseEvents(ignore)
  }

  private updatePointerState(): void {
    const win = this.window
    if (!win || win.isDestroyed() || !this.visible || !win.isVisible() || this.suppressed) return
    if (this.dragging || this.pressing) {
      this.applyMouseIgnore(false)
      return
    }
    const rect = this.pillRect
    if (!rect) return
    const origin = this.windowPos
    const pill = {
      x: origin.x + rect.x,
      y: origin.y + rect.y,
      width: rect.width,
      height: rect.height
    }
    const cursor = screen.getCursorScreenPoint()
    const inside =
      cursor.x >= pill.x &&
      cursor.x <= pill.x + pill.width &&
      cursor.y >= pill.y &&
      cursor.y <= pill.y + pill.height
    this.applyMouseIgnore(!inside)
  }

  private readonly handleDisplayChange = (): void => {
    this.refreshDisplayBounds()
    if (this.dragging || this.pressing) return
    const win = this.window
    if (!win || win.isDestroyed() || win.webContents.isLoading()) return
    this.applyPosition(this.windowPos)
    this.savePosition()
  }

  private createWindow(): void {
    const saved = this.loadSavedPosition()
    const position = saved ? this.clampToDisplays(saved) : this.defaultPosition()
    this.windowPos = position
    const win = new BrowserWindow({
      x: position.x,
      y: position.y,
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      // Keep movable enabled: Electron's `movable: false` makes Chromium
      // decline SC_MOVE, which prevents the native move loop from moving the
      // widget. There is no title bar, so the window is only moved through
      // the guarded native drag path.
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      title: '密码存储器',
      webPreferences: {
        preload: join(__dirname, '../preload/mini.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        webviewTag: false,
        spellcheck: false,
        backgroundThrottling: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        devTools: !app.isPackaged
      }
    })
    this.window = win
    this.readyToShow = false
    this.hwnd = win.getNativeWindowHandle()
    win.setBounds(
      { x: position.x, y: position.y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT },
      false
    )
    win.setAlwaysOnTop(true, 'floating')
    win.setIgnoreMouseEvents(true)
    this.mouseIgnored = true

    win.on('closed', () => {
      if (this.window === win) {
        this.window = null
        this.hwnd = null
      }
    })
    win.once('ready-to-show', () => {
      this.readyToShow = true
      this.showIfAllowed()
    })
    win.webContents.on('did-finish-load', () => {
      this.sendTheme()
      this.sendExpanded()
    })

    if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      const devBase = process.env['ELECTRON_RENDERER_URL'].replace(/\/+$/, '')
      void win.loadURL(`${devBase}/mini.html`)
    } else {
      void win.loadFile(join(__dirname, '../renderer/mini.html')).catch((error) => {
        console.error('mini window load failed', error)
      })
    }
  }

  private sendTheme(): void {
    if (!this.window || this.window.isDestroyed()) return
    this.window.webContents.send('mini:theme', this.theme)
  }

  private sendExpanded(): void {
    if (!this.window || this.window.isDestroyed()) return
    this.window.webContents.send('mini:expanded', this.expanded)
  }

  private sendDragEnded(): void {
    if (!this.window || this.window.isDestroyed()) return
    this.window.webContents.send('mini:dragEnded')
  }

  private destroy(): void {
    this.readyToShow = false
    if (!this.window || this.window.isDestroyed()) {
      this.window = null
      this.hwnd = null
      return
    }
    const win = this.window
    this.window = null
    this.hwnd = null
    win.destroy()
  }
}
