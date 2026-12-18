import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { BrowserWindow } from 'electron'
import { WindowManager } from '../../src/main/windows/windowManager'

vi.mock('../../src/main/windows/miniGuard', () => ({ getMiniGuard: () => null }))

vi.mock('electron', () => ({
  app: { isPackaged: false },
  BrowserWindow: vi.fn(),
  screen: {
    getCursorScreenPoint: () => ({ x: 50, y: 50 }),
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 900, height: 600 } })
  }
}))

afterEach(() => {
  vi.useRealTimers()
})

it('shows the tray menu once per opening and never reopens it on blur', () => {
  vi.useFakeTimers()
  const manager = new WindowManager()
  const popup = Object.assign(new EventEmitter(), {
    setAlwaysOnTop: vi.fn(),
    loadFile: async () => {},
    getNativeWindowHandle: () => Buffer.alloc(8),
    isDestroyed: () => false,
    isFocused: () => false,
    isVisible: () => true,
    setBounds: vi.fn(),
    showInactive: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    hide: vi.fn(),
    webContents: { isDestroyed: () => false, send: vi.fn() }
  })
  vi.mocked(BrowserWindow).mockImplementationOnce(function () {
    return popup as unknown as BrowserWindow
  })
  const click = () => manager['openTrayMenu']({ x: 400, y: 610, width: 24, height: 24 })
  click()
  click()
  vi.advanceTimersByTime(200)
  expect(popup.focus).not.toHaveBeenCalled()
  click()
  vi.advanceTimersByTime(200)
  expect(popup.showInactive).toHaveBeenCalledTimes(2)
  expect(popup.focus).toHaveBeenCalledTimes(1)
  expect(popup.show).not.toHaveBeenCalled()
  popup.emit('blur')
  vi.advanceTimersByTime(20)
  popup.emit('focus')
  vi.advanceTimersByTime(150)
  expect(popup.hide).toHaveBeenCalledTimes(1)
  popup.emit('blur')
  vi.advanceTimersByTime(500)
  expect(popup.hide).toHaveBeenCalledTimes(2)
  expect(popup.focus).toHaveBeenCalledTimes(1)
  expect(popup.show).not.toHaveBeenCalled()
})
