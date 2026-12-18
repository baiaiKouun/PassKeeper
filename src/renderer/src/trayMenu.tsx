import {
  Fragment,
  StrictMode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent
} from 'react'
import { createRoot } from 'react-dom/client'
import { AppWindow, EyeOff, Power, Settings, type LucideIcon } from 'lucide-react'
import type { EffectiveTheme } from '../../shared/contracts'
import type { TrayMenuAction } from '../../shared/trayMenuApi'
import './styles/trayMenu.css'

interface TrayMenuItem {
  action: TrayMenuAction
  label: string
  icon: LucideIcon
  separated?: boolean
}

const mini = window.location.hash === '#mini'
const QUIT: TrayMenuItem = { action: 'quit', label: '退出', icon: Power, separated: true }
const ITEMS: TrayMenuItem[] = mini
  ? [{ action: 'hideMini', label: '隐藏迷你小窗', icon: EyeOff }, QUIT]
  : [
      { action: 'show', label: '显示主界面', icon: AppWindow },
      { action: 'settings', label: '设置', icon: Settings },
      QUIT
    ]

function TrayMenu() {
  const [theme, setTheme] = useState<EffectiveTheme>(
    () => window.passkeeperTrayMenu?.getTheme?.() ?? 'light'
  )
  const [activeIndex, setActiveIndex] = useState(-1)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => window.passkeeperTrayMenu?.onTheme((next) => setTheme(next)), [])

  useEffect(() => {
    rootRef.current?.focus()
    const reset = () => setActiveIndex(-1)
    document.addEventListener('visibilitychange', reset)
    return () => document.removeEventListener('visibilitychange', reset)
  }, [])

  const run = useCallback((action: TrayMenuAction) => {
    window.passkeeperTrayMenu?.select(action)
  }, [])

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        window.passkeeperTrayMenu?.close()
        return
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const count = ITEMS.length
        const step = event.key === 'ArrowDown' ? 1 : -1
        let next: number
        if (activeIndex < 0) next = step > 0 ? 0 : count - 1
        else next = (activeIndex + step + count) % count
        setActiveIndex(next)
        return
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (activeIndex >= 0 && activeIndex < ITEMS.length) run(ITEMS[activeIndex].action)
      }
    },
    [activeIndex, run]
  )

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  // Clicking the transparent shadow padding around the card behaves like
  // clicking outside the menu.
  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.target === rootRef.current) window.passkeeperTrayMenu?.close()
  }

  return (
    <div
      ref={rootRef}
      className="pk-tray-root"
      tabIndex={-1}
      role="menu"
      aria-label={mini ? '迷你小窗菜单' : '托盘菜单'}
      onPointerDown={handlePointerDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        className={mini ? 'pk-tray-menu' : 'pk-tray-menu pk-tray-enter'}
        onMouseLeave={() => setActiveIndex(-1)}
      >
        {ITEMS.map((item, index) => {
          const Icon = item.icon
          return (
            <Fragment key={item.action}>
              {item.separated ? <div className="pk-tray-sep" role="separator" /> : null}
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={`pk-tray-item ${activeIndex === index ? 'is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => run(item.action)}
              >
                <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <TrayMenu />
  </StrictMode>
)
