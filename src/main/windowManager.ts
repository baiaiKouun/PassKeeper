import {
  app,
  BrowserWindow,
  Tray,
  nativeImage,
  screen,
  type Rectangle,
  type WebContents
} from 'electron'
import { join } from 'node:path'
import type { CloseAction, EffectiveTheme, NavigateTarget } from '../shared/contracts'
import type { TrayMenuAction } from '../shared/trayMenuApi'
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
const TRAY_MENU_PAD_X = 12
const TRAY_MENU_PAD_TOP = 8
const TRAY_MENU_PAD_BOTTOM = 14
const TRAY_MENU_GAP = 6
// Clicking the tray icon while the popup is open blurs (hides) it right before
// the new right-click arrives; ignore that re-open request so right-click toggles.
const TRAY_MENU_REOPEN_GUARD_MS = 250
// Closing the Windows tray overflow flyout can hand foreground back to the
// previously active window for a moment right after the popup shows. Blur is
// confirmed after this delay and focus is reclaimed briefly before closing, so
// the menu does not flash.
const TRAY_MENU_BLUR_DELAY_MS = 110
const TRAY_MENU_REFOCUS_CHECK_MS = 130
const TRAY_MENU_RECLAIM_WINDOW_MS = 450
const TRAY_MENU_MAX_REFOCUS = 2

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
  private trayMenuVisible = false
  private trayMenuHiddenAt = 0
  private trayMenuShownAt = 0
  private trayMenuRefocusAttempts = 0
  private trayMenuBlurTimer: ReturnType<typeof setTimeout> | null = null
  private theme: EffectiveTheme = 'light'
  private overlayDimmed = false
  private closeAction: CloseAction = 'ask'
  private closePromptPending = false
  private quitting = false

  createWindow(): void {
    // The tray icon is present for the whole app lifetime, not only after the
    // main window has been hidden to the tray.
    this.ensureTray()
    if (this.window && !this.window.isDestroyed()) {
      this.show()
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

    win.on('ready-to-show', () => {
      if (!win.isDestroyed()) win.show()
    })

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
    if (action === 'quit') {
      this.hideTrayMenu()
      this.quit()
      return
    }
    this.hideTrayMenu()
    if (action === 'settings') this.showWithTarget('settings')
    else this.show()
  }

  hideTrayMenu(): void {
    const win = this.trayMenuWindow
    this.clearTrayMenuBlurTimer()
    if (!this.trayMenuVisible) return
    this.trayMenuVisible = false
    this.trayMenuHiddenAt = Date.now()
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
    this.clearTrayMenuBlurTimer()
    this.tray?.destroy()
    this.tray = null
    this.trayMenuVisible = false
    this.trayMenuHiddenAt = 0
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
      this.ensureTrayMenuWindow()
    })
  }

  private ensureTrayMenuWindow(): BrowserWindow | null {
    if (this.trayMenuWindow && !this.trayMenuWindow.isDestroyed()) {
      return this.trayMenuWindow
    }
    const win = new BrowserWindow({
      width: TRAY_MENU_WIDTH,
      height: TRAY_MENU_HEIGHT,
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
    win.setAlwaysOnTop(true, 'pop-up-menu')
    win.on('blur', () => this.handleTrayMenuBlur())
    win.on('focus', () => {
      this.trayMenuRefocusAttempts = 0
      this.clearTrayMenuBlurTimer()
    })
    win.on('hide', () => this.clearTrayMenuBlurTimer())
    win.on('closed', () => {
      this.clearTrayMenuBlurTimer()
      if (this.trayMenuWindow === win) {
        this.trayMenuWindow = null
        this.trayMenuVisible = false
      }
    })
    if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      const devBase = process.env['ELECTRON_RENDERER_URL'].replace(/\/+$/, '')
      void win.loadURL(`${devBase}/tray-menu.html`)
    } else {
      void win.loadFile(join(__dirname, '../renderer/tray-menu.html')).catch((error) => {
        console.error('tray menu load failed', error)
      })
    }
    return win
  }

  private openTrayMenu(bounds?: Rectangle): void {
    // Right-clicking the tray icon while the popup is open closes it.
    if (this.trayMenuVisible) {
      this.hideTrayMenu()
      return
    }
    // The blur that hid the popup just before this right-click arrived belongs
    // to the same click; ignore the immediate re-open so right-click toggles.
    if (Date.now() - this.trayMenuHiddenAt < TRAY_MENU_REOPEN_GUARD_MS) {
      return
    }
    const win = this.ensureTrayMenuWindow()
    if (!win) return
    const rect = this.resolveTrayRect(bounds)
    const position = this.trayMenuPosition(rect)
    win.setBounds({ x: position.x, y: position.y, width: TRAY_MENU_WIDTH, height: TRAY_MENU_HEIGHT })
    this.sendTrayTheme()
    this.trayMenuVisible = true
    this.trayMenuShownAt = Date.now()
    this.trayMenuRefocusAttempts = 0
    this.clearTrayMenuBlurTimer()
    win.show()
    this.focusTrayMenu(win)
  }

  /**
   * The Windows tray overflow flyout closes as the popup takes focus and can
   * briefly hand foreground back to the previously active window. Confirm
   * blur after a short delay and reclaim focus right after opening instead of
   * hiding immediately, so the popup does not flash. Genuine clicks outside
   * still close it once the delay elapses.
   */
  private handleTrayMenuBlur(): void {
    if (!this.trayMenuVisible) return
    this.clearTrayMenuBlurTimer()
    this.trayMenuBlurTimer = setTimeout(() => {
      this.trayMenuBlurTimer = null
      this.confirmTrayMenuBlur()
    }, TRAY_MENU_BLUR_DELAY_MS)
  }

  private confirmTrayMenuBlur(): void {
    const win = this.trayMenuWindow
    if (!this.trayMenuVisible || !win || win.isDestroyed()) return
    if (win.isFocused()) return
    const recentlyShown = Date.now() - this.trayMenuShownAt < TRAY_MENU_RECLAIM_WINDOW_MS
    if (recentlyShown && this.trayMenuRefocusAttempts < TRAY_MENU_MAX_REFOCUS) {
      this.trayMenuRefocusAttempts += 1
      win.show()
      this.focusTrayMenu(win)
      this.clearTrayMenuBlurTimer()
      this.trayMenuBlurTimer = setTimeout(() => {
        this.trayMenuBlurTimer = null
        this.confirmTrayMenuBlur()
      }, TRAY_MENU_REFOCUS_CHECK_MS)
      return
    }
    this.hideTrayMenu()
  }

  private focusTrayMenu(win: BrowserWindow): void {
    win.focus()
    const guard = getMiniGuard()
    if (!guard || typeof guard.focusWindow !== 'function') return
    try {
      guard.focusWindow(win.getNativeWindowHandle())
    } catch {
      // Ignore native failures; win.focus() already requested focus.
    }
  }

  private clearTrayMenuBlurTimer(): void {
    if (this.trayMenuBlurTimer === null) return
    clearTimeout(this.trayMenuBlurTimer)
    this.trayMenuBlurTimer = null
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
