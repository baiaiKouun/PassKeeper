import { CreditCard, Settings } from 'lucide-react'
import { BrandMark } from './BrandMark'

interface SidebarProps {
  theme: 'light' | 'dark'
  activeView: 'vault' | 'settings'
  onNavigate: (view: 'vault' | 'settings') => void
  onToggleTheme: () => void
  onPlanned: (message: string) => void
}

function KeyMark({ size = 22 }: { size?: number }) {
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

export function Sidebar({
  theme,
  activeView,
  onNavigate,
  onToggleTheme,
  onPlanned
}: SidebarProps) {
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
          className={`pk-nav-btn ${activeView === 'vault' ? 'is-active' : ''}`}
          aria-label="密码"
          aria-current={activeView === 'vault' ? 'page' : undefined}
          onClick={() => onNavigate('vault')}
        >
          <KeyMark size={22} />
        </button>
        <button
          type="button"
          className="pk-nav-btn"
          aria-label="卡片（尚未完成）"
          onClick={() => onPlanned('卡片功能尚未完成')}
        >
          <CreditCard size={20} strokeWidth={1.75} />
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
          className={`pk-nav-btn ${activeView === 'settings' ? 'is-active' : ''}`}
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
