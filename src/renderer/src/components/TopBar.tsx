import { useEffect, useRef } from 'react'
import { LayoutGrid, Plus, Rows3, Search, X } from 'lucide-react'
import type { ViewMode } from '../types'

interface TopBarProps {
  keepQuery?: boolean
  title?: string
  view?: ViewMode
  onViewChange?: (view: ViewMode) => void
  query: string
  onQueryChange: (value: string) => void
  searchOpen: boolean
  onSearchOpenChange: (open: boolean) => void
  onAdd: () => void
}

export function TopBar({
  keepQuery = false,
  title = '密码',
  view,
  onViewChange,
  query,
  onQueryChange,
  searchOpen,
  onSearchOpenChange,
  onAdd
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (searchOpen) inputRef.current?.focus()
  }, [searchOpen])

  const closeSearch = () => {
    onQueryChange('')
    onSearchOpenChange(false)
  }

  useEffect(() => {
    if (!searchOpen || (keepQuery && query)) return
    const handleOutsideClick = (event: MouseEvent) => {
      if (searchRef.current?.contains(event.target as Node)) return
      onQueryChange('')
      onSearchOpenChange(false)
    }
    document.addEventListener('click', handleOutsideClick, true)
    return () => document.removeEventListener('click', handleOutsideClick, true)
  }, [searchOpen, keepQuery, query, onQueryChange, onSearchOpenChange])

  const handleSearchButton = () => {
    if (searchOpen) {
      closeSearch()
    } else {
      onSearchOpenChange(true)
    }
  }

  return (
    <header className="pk-header">
      <h1 className="pk-heading">{title}</h1>

      <div className="pk-toolbar">
        <div ref={searchRef} className={`pk-search ${searchOpen ? 'is-open' : ''}`}>
          <button
            type="button"
            className="pk-search-btn"
            aria-label={searchOpen ? '关闭搜索' : '搜索'}
            aria-expanded={searchOpen}
            onClick={handleSearchButton}
          >
            <Search size={17} strokeWidth={1.9} />
          </button>
          {searchOpen ? (
            <input
              ref={inputRef}
              className="pk-search-input"
              type="text"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  closeSearch()
                }
              }}
              placeholder="搜索"
              aria-label={'搜索' + title}
              autoComplete="off"
              spellCheck={false}
            />
          ) : null}
          {searchOpen && query ? (
            <button
              type="button"
              className="pk-search-clear"
              aria-label="清除搜索"
              onClick={() => {
                onQueryChange('')
                inputRef.current?.focus()
              }}
            >
              <X size={14} strokeWidth={2} />
            </button>
          ) : null}
        </div>

        {view && onViewChange && (
          <div className="pk-view-toggle" role="group" aria-label="展示方式">
            <span
              className={`pk-view-thumb ${view === 'cards' ? 'is-right' : ''}`}
              aria-hidden="true"
            />
            <button
              type="button"
              className={view === 'rows' ? 'is-active' : ''}
              aria-label="横条视图"
              aria-pressed={view === 'rows'}
              onClick={() => onViewChange('rows')}
            >
              <Rows3 size={17} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              className={view === 'cards' ? 'is-active' : ''}
              aria-label="卡片视图"
              aria-pressed={view === 'cards'}
              onClick={() => onViewChange('cards')}
            >
              <LayoutGrid size={16.5} strokeWidth={1.8} />
            </button>
          </div>
        )}

        <button type="button" className="pk-add-btn" aria-label={'新增' + title} onClick={onAdd}>
          <Plus size={20} strokeWidth={2} />
        </button>
      </div>
    </header>
  )
}
