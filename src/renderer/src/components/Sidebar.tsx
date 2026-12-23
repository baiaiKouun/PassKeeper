import { Settings } from 'lucide-react'
import { BrandMark } from './BrandMark'

interface SidebarProps {
  theme: 'light' | 'dark'
  activeView: 'vault' | 'settings' | 'cards'
  onNavigate: (view: 'vault' | 'settings' | 'cards') => void
  onToggleTheme: () => void
}

function KeyMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M10.1 10.1a6.6 6.6 0 1 1 3.8 3.8L11.8 16H9v2.8H6.2V22H2v-3.8Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="17.2" cy="6.8" r="1.55" fill="currentColor" />
    </svg>
  )
}
function CardMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M1.5 8V7a3 3 0 0 1 3-3h15a3 3 0 0 1 3 3v1Zm0 2h21v7a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3Zm4 5a.85.85 0 0 0 0 1.7h4.4a.85.85 0 0 0 0-1.7Z"
      />
    </svg>
  )
}

export function Sidebar({ theme, activeView, onNavigate, onToggleTheme }: SidebarProps) {
  const isDark = theme === 'dark'
  return (
    <aside className="pk-sidebar" aria-label="主导航">
      <div className="pk-brand">
        <div className="pk-brand-badge">
          <BrandMark size={21} />
        </div>
      </div>

      <nav className="pk-nav" aria-label="功能">
        <button
          type="button"
          className="pk-nav-btn"
          aria-label="密码"
          aria-current={activeView === 'vault' ? 'page' : undefined}
          onClick={() => onNavigate('vault')}
        >
          <KeyMark />
        </button>
        <button
          type="button"
          className="pk-nav-btn pk-nav-cards"
          aria-label="卡片"
          aria-current={activeView === 'cards' ? 'page' : undefined}
          onClick={() => onNavigate('cards')}
        >
          <CardMark />
        </button>
      </nav>

      <div className="pk-sidebar-bottom">
        <button
          type="button"
          className={`pk-theme-toggle ${isDark ? 'is-dark' : ''}`}
          role="switch"
          aria-checked={isDark}
          aria-label="夜间模式"
          onClick={onToggleTheme}
        >
          <span className="pk-theme-track" aria-hidden="true">
            <span className="pk-theme-knob">
              <svg
                className="pk-theme-sun"
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              >
                <circle cx="12" cy="12" r="4.2" />
                <path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8" />
              </svg>
              <svg
                className="pk-theme-moon"
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M20.4 14.6A8.6 8.6 0 0 1 9.4 3.6a8.6 8.6 0 1 0 11 11Z" />
              </svg>
            </span>
          </span>
        </button>
        <button
          type="button"
          className="pk-nav-btn"
          aria-label="设置"
          aria-current={activeView === 'settings' ? 'page' : undefined}
          onClick={() => onNavigate('settings')}
        >
          <Settings size={19} strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  )
}
