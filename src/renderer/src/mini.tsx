import {
  StrictMode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type TransitionEvent
} from 'react'
import { createRoot } from 'react-dom/client'
import { CreditCard } from 'lucide-react'
import type { EffectiveTheme } from '../../shared/contracts'
import type { MiniState, MiniTarget } from '../../shared/miniApi'
import { BrandMark } from './components/BrandMark'
import './styles/mini.css'

const DRAG_THRESHOLD = 4
const LONG_PRESS_MS = 220
const CLICK_SUPPRESS_MS = 180

const DEFAULT_MINI_STATE: MiniState = { theme: 'light', expanded: false }

interface PressState {
  pointerId: number
  capture: Element
  screenX: number
  screenY: number
  dragging: boolean
  timer: number | null
}

// `screenX/screenY` are only used for the pointer-move drag threshold; the
// native move loop anchors itself to the press point it sampled on pointerdown.

function KeyMark({ size = 19 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="8.2" cy="8.2" r="4.15" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M11.15 11.15 20.15 20.15"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M15.7 15.7 18.2 13.2M18.15 18.15 20.65 15.65"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  )
}

function MiniApp() {
  const [initial] = useState<MiniState>(
    () => window.passkeeperMini?.getState?.() ?? DEFAULT_MINI_STATE
  )
  const [theme, setTheme] = useState<EffectiveTheme>(initial.theme)
  const [expanded, setExpanded] = useState(initial.expanded)
  const [dragging, setDragging] = useState(false)

  const capsuleRef = useRef<HTMLDivElement | null>(null)
  const expandedRef = useRef(expanded)
  const pressRef = useRef<PressState | null>(null)
  const suppressClickUntilRef = useRef(0)
  const reportFrameRef = useRef(0)

  expandedRef.current = expanded

  const scheduleReport = useCallback(() => {
    if (reportFrameRef.current !== 0) return
    reportFrameRef.current = window.requestAnimationFrame(() => {
      reportFrameRef.current = 0
      const el = capsuleRef.current
      const api = window.passkeeperMini
      if (!el || !api) return
      const rect = el.getBoundingClientRect()
      api.reportPillRect({
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height
      })
    })
  }, [])

  const clearPress = useCallback((releaseCapture: boolean) => {
    const press = pressRef.current
    if (!press) return
    pressRef.current = null
    if (press.timer !== null) {
      window.clearTimeout(press.timer)
      press.timer = null
    }
    if (releaseCapture) {
      try {
        if (press.capture.hasPointerCapture?.(press.pointerId)) {
          press.capture.releasePointerCapture(press.pointerId)
        }
      } catch {
        // Ignore capture release errors.
      }
    }
  }, [])

  useEffect(() => {
    const api = window.passkeeperMini
    if (!api) return
    const offTheme = api.onTheme((next) => setTheme(next))
    const offExpanded = api.onExpanded((next) => setExpanded(next))
    // The native move loop consumes the pointer events, so the main process
    // signals when the drag (and mouse release) is over.
    const offDragEnded = api.onDragEnded(() => {
      clearPress(true)
      setDragging(false)
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS
      window.passkeeperMini?.setPressing(false)
    })
    return () => {
      offTheme()
      offExpanded()
      offDragEnded()
    }
  }, [clearPress])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useLayoutEffect(() => {
    scheduleReport()
  }, [expanded, scheduleReport])

  useEffect(() => {
    const el = capsuleRef.current
    if (!el) return
    const observer = new ResizeObserver(() => scheduleReport())
    observer.observe(el)
    return () => observer.disconnect()
  }, [scheduleReport])

  useEffect(() => {
    return () => {
      if (reportFrameRef.current !== 0) {
        window.cancelAnimationFrame(reportFrameRef.current)
        reportFrameRef.current = 0
      }
      const press = pressRef.current
      if (press?.timer != null) window.clearTimeout(press.timer)
      pressRef.current = null
    }
  }, [])

  const setExpandedState = useCallback((next: boolean) => {
    window.passkeeperMini?.setExpanded(next)
    setExpanded(next)
  }, [])

  const beginNativeDrag = useCallback(
    (press: PressState) => {
      if (press.timer !== null) {
        window.clearTimeout(press.timer)
        press.timer = null
      }
      if (press.dragging) return
      press.dragging = true
      setDragging(true)
      window.passkeeperMini?.startNativeDrag()
    },
    []
  )

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const target = event.target as Element | null
    if (target?.closest('.pk-mini-btn')) return
    const capture = (target?.closest('.pk-mini-mark') ?? event.currentTarget) as Element
    try {
      capture.setPointerCapture(event.pointerId)
    } catch {
      // Ignore capture errors.
    }
    const press: PressState = {
      pointerId: event.pointerId,
      capture,
      screenX: event.screenX,
      screenY: event.screenY,
      dragging: false,
      timer: null
    }
    press.timer = window.setTimeout(() => {
      if (pressRef.current !== press) return
      beginNativeDrag(press)
    }, LONG_PRESS_MS)
    pressRef.current = press
    // Keep the window interactive for the whole press so the press point is
    // recorded natively before the move loop starts.
    window.passkeeperMini?.setPressing(true)
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const press = pressRef.current
    if (!press || press.dragging) return
    const dx = event.screenX - press.screenX
    const dy = event.screenY - press.screenY
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
    beginNativeDrag(press)
  }

  const finishPress = (cancelled: boolean) => {
    const press = pressRef.current
    if (!press) return
    if (press.dragging) {
      // The native move loop owns the pointer now; `dragEnded` resets state.
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS
      return
    }
    clearPress(true)
    if (cancelled) suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS
    window.passkeeperMini?.setPressing(false)
  }

  const handleMarkClick = () => {
    if (Date.now() < suppressClickUntilRef.current) return
    setExpandedState(!expandedRef.current)
  }

  const handleOpen = (target: MiniTarget) => {
    setExpandedState(false)
    window.passkeeperMini?.open(target)
  }

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.propertyName === 'width') scheduleReport()
  }

  return (
    <div className="pk-mini-root">
      <div
        ref={capsuleRef}
        className={`pk-mini ${expanded ? 'is-expanded' : ''} ${dragging ? 'is-dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={() => finishPress(false)}
        onPointerCancel={() => finishPress(true)}
        onTransitionEnd={handleTransitionEnd}
      >
        <div className="pk-mini-actions">
          <button
            type="button"
            className="pk-mini-btn"
            aria-label="密码"
            tabIndex={expanded ? 0 : -1}
            onClick={() => handleOpen('vault')}
          >
            <KeyMark size={19} />
          </button>
          <span className="pk-mini-divider" aria-hidden="true" />
          <button
            type="button"
            className="pk-mini-btn"
            aria-label="卡片"
            tabIndex={expanded ? 0 : -1}
            onClick={() => handleOpen('cards')}
          >
            <CreditCard size={18} strokeWidth={1.8} />
          </button>
          <span className="pk-mini-divider" aria-hidden="true" />
        </div>
        <button
          type="button"
          className="pk-mini-mark"
          aria-label={expanded ? '收起迷你界面' : '展开迷你界面'}
          aria-expanded={expanded}
          onClick={handleMarkClick}
        >
          <BrandMark size={22} />
        </button>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <MiniApp />
  </StrictMode>
)
