import {
  app,
  BrowserWindow,
  Tray,
  nativeImage,
  screen,
  type Point,
  type Rectangle,
  type WebContents
} from 'electron'
import { join } from 'node:path'
import type { CloseAction, EffectiveTheme, NavigateTarget } from '../../shared/contracts'
import type { TrayMenuAction } from '../../shared/trayMenuApi'
import { getMiniGuard } from './miniGuard'

interface WindowPalette {
  background: string
  overlayColor: string
  symbolColor: string
  dimOverlayColor: string
  dimSymbolColor: string
}

const TITLE_BAR_HEIGHT = 40

// Custom themed tray popup: a 184x145 DIP transparent window whose visible
// card is 160x123 DIP. The padding leaves room for the card's soft shadow.
const TRAY_MENU_WIDTH = 184
const TRAY_MENU_HEIGHT = 145
const MINI_MENU_HEIGHT = 111
const TRAY_MENU_PAD_X = 12
const TRAY_MENU_PAD_TOP = 8
const TRAY_MENU_PAD_BOTTOM = 14
const TRAY_MENU_GAP = 6
const TRAY_MENU_ACTIVATE_DELAY_MS = 90
const TRAY_MENU_BLUR_DELAY_MS = 100

const WINDOW_PALETTE: Record<EffectiveTheme, WindowPalette> = {
  light: {
    background: '#F7F4EC',
    overlayColor: '#F7F4EC',
    symbolColor: '#4A554D',
    dimOverlayColor: '#CBC8C0',
    dimSymbolColor: '#444C44'
  },
  dark: {
    background: '#1B1F1C',
    overlayColor: '#1B1F1C',
    symbolColor: '#C9D1C3',
    dimOverlayColor: '#0D0F0D',
    dimSymbolColor: '#60645E'
  }
}

/** Owns the main window lifecycle, native title bar theming, close prompt flow, and tray. */
export class WindowManager {
  private window: BrowserWindow | null = null
  private tray: Tray | null = null
  private trayMenuWindow: BrowserWindow | null = null
  private menuSource: 'tray' | 'mini' = 'tray'
  private trayMenuVisible = false
  private menuReady = false
  private trayClickGuardUntil = 0
  private trayMenuTimer: ReturnType<typeof setTimeout> | null = null
  private theme: EffectiveTheme = 'light'
  private overlayDimmed = false
  private closeAction: CloseAction = 'ask'
  private closePromptPending = false
  private quitting = false

  createWindow({ startHidden = false } = {}): void {
    // The tray icon is present for the whole app lifetime, not only after the
    // main window has been hidden to the tray.
    this.ensureTray()
    if (this.window && !this.window.isDestroyed()) {
      if (!startHidden) this.show()
      return
    }

    const palette = WINDOW_PALETTE[this.theme]
    const win = new BrowserWindow({
      width: 1180,
      height: 780,
      minWidth: 940,
      minHeight: 620,
      show: false,
      title: '密码存储器',
      icon: this.resolveIconPath(),
      backgroundColor: palette.background,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: this.overlayDimmed ? palette.dimOverlayColor : palette.overlayColor,
        symbolColor: this.overlayDimmed ? palette.dimSymbolColor : palette.symbolColor,
        height: TITLE_BAR_HEIGHT
      },
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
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

    if (!startHidden) {
      win.once('ready-to-show', () => {
        if (!win.isDestroyed()) win.show()
      })
    }

    win.on('close', (event) => {
      if (this.quitting) return
      event.preventDefault()
      if (this.closeAction === 'quit') {
        this.quit()
        return
      }
      if (this.closeAction === 'tray') {
        this.hideToTray()
        return
      }
      if (this.closePromptPending) return
      this.closePromptPending = true
      win.webContents.send('window:close-requested')
    })

    win.on('closed', () => {
      if (this.window === win) this.window = null
    })

    if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'))
    }
  }

  hasWindow(): boolean {
    return this.window !== null && !this.window.isDestroyed()
  }

  getWindow(): BrowserWindow | null {
    return this.window !== null && !this.window.isDestroyed() ? this.window : null
  }

  show(): void {
    if (!this.window || this.window.isDestroyed()) return
    if (this.window.isMinimized()) this.window.restore()
    this.window.show()
    this.window.focus()
  }

  showWithTarget(target: NavigateTarget): void {
    if (!this.hasWindow()) {
      this.createWindow()
      this.sendNavigate(target)
      return
    }
    this.show()
    this.sendNavigate(target)
  }

  /** Routes an action picked in the custom tray popup. */
  handleTrayAction(action: TrayMenuAction): void {
    if (!this.trayMenuVisible) return
    const source = this.menuSource
    this.hideTrayMenu()
    if (action === 'quit') this.quit()
    else if (source === 'mini') {
      if (action === 'hideMini') this.getWindow()?.webContents.send('mini:hideRequested')
    } else if (action === 'settings') this.showWithTarget('settings')
    else if (action === 'show') this.show()
  }

  hideTrayMenu(): void {
    const win = this.trayMenuWindow
    this.clearTrayMenuTimer()
    if (!this.trayMenuVisible) return
    this.trayMenuVisible = false
    if (win && !win.isDestroyed() && win.isVisible()) win.hide()
  }

  ownsTrayMenuWebContents(contents: WebContents): boolean {
    return (
      this.trayMenuWindow !== null &&
      !this.trayMenuWindow.isDestroyed() &&
      this.trayMenuWindow.webContents === contents
    )
  }

  private sendNavigate(target: NavigateTarget): void {
    const win = this.window
    if (!win || win.isDestroyed()) return
    const send = () => {
      if (!win.isDestroyed()) win.webContents.send('app:navigate', target)
    }
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
    else send()
  }

  hideToTray(): void {
    this.closePromptPending = false
    this.ensureTray()
    this.window?.hide()
  }

  cancelClosePrompt(): void {
    this.closePromptPending = false
  }

  quit(): void {
    this.closePromptPending = false
    this.quitting = true
    app.quit()
  }

  prepareToQuit(): void {
    this.quitting = true
    this.closePromptPending = false
    this.clearTrayMenuTimer()
    this.tray?.destroy()
    this.tray = null
    this.trayMenuVisible = false
    if (this.trayMenuWindow && !this.trayMenuWindow.isDestroyed()) {
      this.trayMenuWindow.destroy()
    }
    this.trayMenuWindow = null
  }

  setTheme(theme: EffectiveTheme): void {
    this.theme = theme
    this.applyOverlay()
    this.sendTrayTheme()
  }

  setCloseAction(action: CloseAction): void {
    this.closeAction = action
  }

  setOverlayDimmed(dimmed: boolean): void {
    this.overlayDimmed = dimmed
    this.applyOverlay()
  }

  private applyOverlay(): void {
    if (!this.window || this.window.isDestroyed()) return
    const palette = WINDOW_PALETTE[this.theme]
    this.window.setTitleBarOverlay({
      color: this.overlayDimmed ? palette.dimOverlayColor : palette.overlayColor,
      symbolColor: this.overlayDimmed ? palette.dimSymbolColor : palette.symbolColor,
      height: TITLE_BAR_HEIGHT
    })
    this.window.setBackgroundColor(palette.background)
  }

  private resolveIconPath(): string {
    return app.isPackaged
      ? join(process.resourcesPath, 'icon.ico')
      : join(__dirname, '../../build/icon.ico')
  }

  private ensureTray(): void {
    if (this.tray) return
    const icon = nativeImage.createFromPath(this.resolveIconPath())
    if (icon.isEmpty()) return
    this.tray = new Tray(icon)
    this.tray.setToolTip('密码存储器')
    // No native context menu: right-click opens our themed popup instead.
    this.tray.on('click', () => {
      this.hideTrayMenu()
      this.show()
    })
    this.tray.on('double-click', () => {
      this.hideTrayMenu()
      this.show()
    })
    this.tray.on('right-click', (_event, bounds) => this.openTrayMenu(bounds))
    // Pre-create the popup once the cursor reaches the icon so the first
    // right-click opens without waiting for a renderer to spin up.
    this.tray.on('mouse-enter', () => {
      if (!this.trayMenuVisible) this.ensureTrayMenuWindow()
    })
  }

  private ensureTrayMenuWindow(source: 'tray' | 'mini' = 'tray'): BrowserWindow {
    if (this.trayMenuWindow && !this.trayMenuWindow.isDestroyed()) {
      if (source === this.menuSource) return this.trayMenuWindow
      this.hideTrayMenu()
      this.trayMenuWindow.destroy()
    }
    this.menuSource = source
    const win = new BrowserWindow({
      width: TRAY_MENU_WIDTH,
      height: source === 'mini' ? MINI_MENU_HEIGHT : TRAY_MENU_HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      focusable: true,
      title: '密码存储器',
      webPreferences: {
        preload: join(__dirname, '../preload/trayMenu.js'),
        additionalArguments: [`--passkeeper-menu-theme=${this.theme}`],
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
    this.trayMenuWindow = win
    this.menuReady = false
    win.once('ready-to-show', () => {
      if (this.trayMenuWindow !== win || win.isDestroyed()) return
      this.menuReady = true
      if (this.trayMenuVisible) this.activateMenu(win)
    })
    win.setAlwaysOnTop(true, 'pop-up-menu')
    win.on('blur', () => {
      if (!this.trayMenuVisible || this.trayMenuWindow !== win) return
      const rect = source === 'tray' ? this.resolveTrayRect() : null
      const { x, y } = screen.getCursorScreenPoint()
      const onIcon =
        rect && x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height
      this.clearTrayMenuTimer()
      this.trayMenuTimer = setTimeout(() => {
        this.trayMenuTimer = null
        if (win.isDestroyed() || win.isFocused()) return
        if (onIcon) this.trayClickGuardUntil = Date.now() + 250
        this.hideTrayMenu()
      }, TRAY_MENU_BLUR_DELAY_MS)
    })
    win.on('focus', () => this.clearTrayMenuTimer())
    win.on('hide', () => {
      this.clearTrayMenuTimer()
      this.trayMenuVisible = false
    })
    win.on('closed', () => {
      if (this.trayMenuWindow === win) {
        this.clearTrayMenuTimer()
        this.trayMenuWindow = null
        this.trayMenuVisible = false
      }
    })
    if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      const devBase = process.env['ELECTRON_RENDERER_URL'].replace(/\/+$/, '')
      void win.loadURL(`${devBase}/tray-menu.html#${source}`)
    } else {
      void win
        .loadFile(join(__dirname, '../renderer/tray-menu.html'), { hash: source })
        .catch((error) => {
          console.error('tray menu load failed', error)
        })
    }
    return win
  }

  private openTrayMenu(bounds?: Rectangle): void {
    // Right-clicking the tray icon while the popup is open closes it.
    if (this.trayMenuVisible && this.menuSource === 'tray') {
      this.hideTrayMenu()
      return
    }
    if (Date.now() < this.trayClickGuardUntil) {
      this.trayClickGuardUntil = 0
      return
    }
    const win = this.ensureTrayMenuWindow()
    const rect = this.resolveTrayRect(bounds)
    const position = this.trayMenuPosition(rect)
    win.setBounds({
      x: position.x,
      y: position.y,
      width: TRAY_MENU_WIDTH,
      height: TRAY_MENU_HEIGHT
    })
    this.showMenu(win)
  }

  openMiniMenu(cursor: Point): void {
    const win = this.ensureTrayMenuWindow('mini')
    const area = screen.getDisplayNearestPoint(cursor).workArea
    const x =
      cursor.x + TRAY_MENU_WIDTH <= area.x + area.width ? cursor.x : cursor.x - TRAY_MENU_WIDTH
    const y =
      cursor.y + MINI_MENU_HEIGHT <= area.y + area.height ? cursor.y : cursor.y - MINI_MENU_HEIGHT
    win.setBounds({
      x: Math.max(area.x, x),
      y: Math.max(area.y, y),
      width: TRAY_MENU_WIDTH,
      height: MINI_MENU_HEIGHT
    })
    this.showMenu(win)
  }

  hideMiniMenu(): void {
    if (this.menuSource === 'mini') this.hideTrayMenu()
  }

  private showMenu(win: BrowserWindow): void {
    this.trayMenuVisible = true
    this.clearTrayMenuTimer()
    if (this.menuReady) this.activateMenu(win)
  }

  private activateMenu(win: BrowserWindow): void {
    this.sendTrayTheme()
    this.trayMenuTimer = setTimeout(() => {
      this.trayMenuTimer = null
      if (!this.trayMenuVisible || win.isDestroyed() || win.isFocused()) return
      win.focus()
      if (!win.isFocused()) {
        try {
          getMiniGuard()?.focusWindow?.(win.getNativeWindowHandle())
        } catch {}
      }
    }, TRAY_MENU_ACTIVATE_DELAY_MS)
    if (!win.isVisible()) win.showInactive()
  }

  private clearTrayMenuTimer(): void {
    if (this.trayMenuTimer === null) return
    clearTimeout(this.trayMenuTimer)
    this.trayMenuTimer = null
  }

  private resolveTrayRect(bounds?: Rectangle): Rectangle | null {
    if (bounds && bounds.width > 0 && bounds.height > 0) return bounds
    try {
      const trayBounds = this.tray?.getBounds()
      if (trayBounds && trayBounds.width > 0 && trayBounds.height > 0) return trayBounds
    } catch {
      // Fall back to the cursor position below.
    }
    return null
  }

  private trayMenuPosition(rect: Rectangle | null): { x: number; y: number } {
    const cursor = screen.getCursorScreenPoint()
    const anchor: Rectangle = rect ?? { x: cursor.x, y: cursor.y, width: 1, height: 1 }
    const display = screen.getDisplayMatching(anchor)
    const wa = display.workArea
    const cx = anchor.x + anchor.width / 2
    const cy = anchor.y + anchor.height / 2
    const cardBottomOffset = TRAY_MENU_HEIGHT - TRAY_MENU_PAD_BOTTOM
    let x: number
    let y: number
    if (cx < wa.x) {
      // Left taskbar: open to the right of the icon, bottom aligned.
      x = anchor.x + anchor.width + TRAY_MENU_GAP - TRAY_MENU_PAD_X
      y = anchor.y + anchor.height - cardBottomOffset
    } else if (cx > wa.x + wa.width) {
      // Right taskbar: open to the left of the icon, bottom aligned.
      x = anchor.x - TRAY_MENU_GAP - (TRAY_MENU_WIDTH - TRAY_MENU_PAD_X)
      y = anchor.y + anchor.height - cardBottomOffset
    } else if (cy < wa.y) {
      // Top taskbar: open below the icon.
      x = cx - TRAY_MENU_WIDTH / 2
      y = anchor.y + anchor.height + TRAY_MENU_GAP - TRAY_MENU_PAD_TOP
    } else {
      // Bottom taskbar (the default): open above the icon.
      x = cx - TRAY_MENU_WIDTH / 2
      y = anchor.y - TRAY_MENU_GAP - cardBottomOffset
    }
    const maxX = Math.max(wa.x, wa.x + wa.width - TRAY_MENU_WIDTH)
    const maxY = Math.max(wa.y, wa.y + wa.height - TRAY_MENU_HEIGHT)
    return {
      x: Math.round(Math.min(Math.max(x, wa.x), maxX)),
      y: Math.round(Math.min(Math.max(y, wa.y), maxY))
    }
  }

  private sendTrayTheme(): void {
    const win = this.trayMenuWindow
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('tray:theme', this.theme)
  }
}
