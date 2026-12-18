import { app, BrowserWindow, screen, type Point, type WebContents } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EffectiveTheme } from '../../shared/contracts'
import type { MiniRect } from '../../shared/miniApi'
import type { WindowManager } from './windowManager'
import { getMiniGuard } from './miniGuard'
import {
  anchor,
  place,
  restore,
  pointerState,
  WINDOW_WIDTH,
  WINDOW_HEIGHT,
  type Placement
} from './miniGeometry'

const POSITION_FILE = 'mini-window.json'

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
  private placement: Placement | null = null
  private pillRect: MiniRect | null = null
  private pollTimer: ReturnType<typeof setTimeout> | null = null
  private guardTimer: ReturnType<typeof setInterval> | null = null
  private eventTimer: ReturnType<typeof setTimeout> | null = null
  private watchMessage = 0
  private dragMessage = 0
  private mouseIgnored = true

  constructor(private readonly menus: Pick<WindowManager, 'openMiniMenu' | 'hideMiniMenu'>) {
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
      this.suppressed = false
      this.expanded = false
      this.applyMouseIgnore(true)
      this.window?.hide()
      this.sendExpanded()
      return
    }
    if (!this.window || this.window.isDestroyed()) this.createWindow()
    this.startGuard()
    this.checkVisibilityGuard()
    this.showIfAllowed()
    this.sendExpanded()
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

  setPressing(pressing: boolean): void {
    if (this.dragging || !this.visible || this.suppressed) return
    this.pressing = pressing
    if (pressing) {
      this.stopPolling()
      this.applyMouseIgnore(false)
    } else {
      this.checkVisibilityGuard()
      this.startPolling()
    }
  }

  startNativeDrag(x: number, y: number): void {
    const win = this.window
    if (!win || win.isDestroyed() || this.dragging) return
    const guard = getMiniGuard()
    if (!guard || !this.visible || this.suppressed || !this.pressing || !this.hwnd) {
      this.setPressing(false)
      this.sendDragEnded()
      return
    }
    this.dragging = true
    this.stopPolling()
    try {
      this.dragMessage = guard.beginMove(this.hwnd, x / WINDOW_WIDTH, y / WINDOW_HEIGHT)
      if (this.dragMessage) {
        win.hookWindowMessage(this.dragMessage, () => {
          setImmediate(() => {
            if (win === this.window && this.dragging) this.finishNativeDrag(win)
          })
        })
        return
      }
    } catch {}
    this.finishNativeDrag(win)
  }

  private finishNativeDrag(win: BrowserWindow): void {
    if (this.dragMessage && win.isWindowMessageHooked(this.dragMessage)) {
      win.unhookWindowMessage(this.dragMessage)
    }
    this.dragMessage = 0
    this.dragging = false
    this.pressing = false
    const bounds = win.getBounds()
    this.applyPosition(
      place(bounds, screen.getDisplayNearestPoint(anchor(bounds)), screen.getAllDisplays())
    )
    this.checkVisibilityGuard()
    this.startPolling()
    this.sendDragEnded()
  }

  setPillRect(rect: MiniRect): void {
    this.pillRect = rect
    this.startPolling()
  }

  ownsWebContents(contents: WebContents): boolean {
    return (
      this.window !== null && !this.window.isDestroyed() && this.window.webContents === contents
    )
  }

  dispose(): void {
    this.visible = false
    this.stopPolling()
    this.stopGuard()
    screen.removeListener('display-added', this.handleDisplayChange)
    screen.removeListener('display-removed', this.handleDisplayChange)
    screen.removeListener('display-metrics-changed', this.handleDisplayChange)
    this.destroy()
  }

  private showIfAllowed(): void {
    const win = this.window
    if (!win || win.isDestroyed() || !this.visible || this.suppressed || !this.readyToShow) return
    if (!win.isVisible()) win.showInactive()
    this.startPolling()
  }

  private startPolling(): void {
    if (
      this.pollTimer !== null ||
      !this.visible ||
      this.suppressed ||
      this.dragging ||
      this.pressing ||
      !this.placement ||
      !this.pillRect ||
      !this.window?.isVisible()
    ) {
      return
    }
    const { ignore, delay } = pointerState(
      screen.getCursorScreenPoint(),
      this.placement,
      this.pillRect
    )
    this.applyMouseIgnore(ignore)
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null
      this.startPolling()
    }, delay)
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) clearTimeout(this.pollTimer)
    this.pollTimer = null
  }

  private startGuard(): void {
    const guard = getMiniGuard()
    if (this.guardTimer !== null || !guard || !this.hwnd || !this.window) return
    try {
      this.watchMessage = guard.watch(this.hwnd)
      if (this.watchMessage) {
        this.window.hookWindowMessage(this.watchMessage, () => {
          if (this.eventTimer !== null || this.dragging || !this.visible) return
          this.eventTimer = setTimeout(() => {
            this.eventTimer = null
            this.checkVisibilityGuard()
          }, 40)
        })
      }
    } catch {
      this.stopGuard()
    }
    this.guardTimer = setInterval(() => this.checkVisibilityGuard(), this.watchMessage ? 1500 : 300)
  }

  private stopGuard(): void {
    if (this.guardTimer !== null) clearInterval(this.guardTimer)
    if (this.eventTimer !== null) clearTimeout(this.eventTimer)
    this.guardTimer = null
    this.eventTimer = null
    if (this.watchMessage) {
      getMiniGuard()?.watch()
      if (this.window && !this.window.isDestroyed())
        this.window.unhookWindowMessage(this.watchMessage)
      this.watchMessage = 0
    }
  }

  private checkVisibilityGuard(): void {
    if (!this.visible || this.dragging || this.pressing) return
    const win = this.window
    const hwnd = this.hwnd
    if (!win || win.isDestroyed() || !hwnd) return
    const guard = getMiniGuard()
    if (!guard) return
    const rect = this.pillRect ?? {
      x: WINDOW_WIDTH / 2 - 24,
      y: WINDOW_HEIGHT / 2 - 24,
      width: 48,
      height: 48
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
  }

  private applyPosition(next: Placement): void {
    const win = this.window
    if (!win || win.isDestroyed()) return
    const bounds = win.getBounds()
    const directionChanged = next.expandRight !== this.placement?.expandRight
    this.placement = next
    if (directionChanged) this.sendExpanded()
    if (
      bounds.x !== next.x ||
      bounds.y !== next.y ||
      Math.abs(bounds.width - WINDOW_WIDTH) > 1 ||
      Math.abs(bounds.height - WINDOW_HEIGHT) > 1
    ) {
      win.setBounds({ x: next.x, y: next.y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT }, false)
    }
    try {
      writeFileSync(this.positionFile(), JSON.stringify(next))
    } catch {}
  }

  private positionFile(): string {
    return join(app.getPath('userData'), POSITION_FILE)
  }

  private loadPosition(): Placement {
    try {
      const data = JSON.parse(readFileSync(this.positionFile(), 'utf8'))
      if (Number.isFinite(data?.x) && Number.isFinite(data?.y)) return this.restorePosition(data)
    } catch {}
    const display = screen.getPrimaryDisplay()
    const area = display.workArea
    return place(
      {
        x: area.x + area.width - (WINDOW_WIDTH + WINDOW_HEIGHT) / 2,
        y: area.y + (area.height - WINDOW_HEIGHT) / 2
      },
      display,
      screen.getAllDisplays()
    )
  }

  private restorePosition(position: Point & Partial<Placement>): Placement {
    return restore(position, screen.getAllDisplays(), (point) =>
      screen.getDisplayNearestPoint(point)
    )
  }

  private readonly handleDisplayChange = (): void => {
    if (this.dragging || !this.window || !this.placement) return
    this.applyPosition(this.restorePosition(this.placement))
    this.checkVisibilityGuard()
  }

  private applyMouseIgnore(ignore: boolean): void {
    if (this.mouseIgnored === ignore) return
    const win = this.window
    if (!win || win.isDestroyed()) return
    this.mouseIgnored = ignore
    win.setIgnoreMouseEvents(ignore)
  }

  private createWindow(): void {
    const position = this.loadPosition()
    this.placement = position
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

    win.webContents.on('context-menu', (event, params) => {
      event.preventDefault()
      if (this.visible && !this.suppressed && !this.pressing && !this.dragging && win.isVisible()) {
        const bounds = win.getContentBounds()
        this.menus.openMiniMenu({ x: bounds.x + params.x, y: bounds.y + params.y })
      }
    })
    win.on('hide', () => this.menus.hideMiniMenu())
    win.on('closed', () => {
      this.menus.hideMiniMenu()
      if (this.window === win) {
        this.stopPolling()
        this.stopGuard()
        this.dragging = false
        this.pressing = false
        this.pillRect = null
        this.dragMessage = 0
        this.window = null
        this.hwnd = null
      }
    })
    win.once('ready-to-show', () => {
      this.readyToShow = true
      this.checkVisibilityGuard()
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
    this.window.webContents.send(
      'mini:expanded',
      this.expanded,
      this.placement?.expandRight ?? false
    )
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
