import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { Plus, SearchX } from 'lucide-react'
import { DEFAULT_SETTINGS } from './shared/contracts'
import type {
  AppSettings,
  BootstrapResult,
  EffectiveTheme,
  NavigateTarget,
  ThemeMode,
  VaultItemFull,
  VaultItemInput,
  VaultItemSummary,
  VaultMode
} from './shared/contracts'
import { makeSymbol, makeTone } from './lib/item'
import type { PasswordItem, ViewMode } from './types'
import { AddDialog } from './components/AddDialog'
import { ClosePromptDialog } from './components/ClosePromptDialog'
import { ConfirmDialog } from './components/ConfirmDialog'
import { ErrorScreen, LoadingScreen, UnlockScreen } from './components/BootScreens'
import { Sidebar } from './components/Sidebar'
import { PasswordEntry } from './components/ItemViews'
import { Toast } from './components/Toast'
import { TooltipPrimitive } from './components/Tooltip'
import { TopBar } from './components/TopBar'

const CardsPage = lazy(() =>
  import('./components/CardsPage').then((m) => ({ default: m.CardsPage }))
)
const SettingsPage = lazy(() =>
  import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage }))
)

type Phase = 'loading' | 'error' | 'locked' | 'ready'
type ActiveView = 'cards' | 'vault' | 'settings'

interface BootErrorState {
  error: string
}

interface RevealedState {
  id: string
  password: string
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [mode, setMode] = useState<VaultMode>('dpapi')
  const [bootError, setBootError] = useState<BootErrorState | null>(null)
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS })
  const [vaultPath, setVaultPath] = useState('')
  const [version, setVersion] = useState('')
  const [items, setItems] = useState<VaultItemSummary[]>([])
  const [activeView, setActiveView] = useState<ActiveView>('vault')

  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [revealed, setRevealed] = useState<RevealedState | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [editItem, setEditItem] = useState<VaultItemFull | null>(null)
  const [deleting, setDeleting] = useState<PasswordItem | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [closePromptOpen, setClosePromptOpen] = useState(false)
  const [cardModalOpen, setCardModalOpen] = useState(false)
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)

  const revealedRef = useRef<RevealedState | null>(null)
  const revealTimer = useRef<number | null>(null)
  const toastTimer = useRef<number | null>(null)

  const showToast = useCallback((text: string) => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    setToast({ id: Date.now(), text })
    toastTimer.current = window.setTimeout(() => {
      toastTimer.current = null
      setToast(null)
    }, 2400)
  }, [])

  const clearRevealTimer = useCallback(() => {
    if (revealTimer.current !== null) {
      window.clearTimeout(revealTimer.current)
      revealTimer.current = null
    }
  }, [])

  const hideRevealed = useCallback(() => {
    clearRevealTimer()
    revealedRef.current = null
    setRevealed(null)
  }, [clearRevealTimer])

  useEffect(() => {
    return () => {
      if (revealTimer.current !== null) window.clearTimeout(revealTimer.current)
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    }
  }, [])

  useEffect(() => {
    const onVisibility = () => {
      document.documentElement.classList.toggle('pk-hidden', document.hidden)
      if (!document.hidden) return
      hideRevealed()
      setSessionCounts(null)
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
      setToast(null)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [hideRevealed])

  const applyBootstrap = useCallback((bootstrap: BootstrapResult) => {
    setSettings(bootstrap.settings)
    setVaultPath(bootstrap.vaultPath)
    setVersion(bootstrap.version)
    setBootError(null)
    setMode(bootstrap.status.mode)
    if (bootstrap.status.state === 'error') {
      setItems([])
      setBootError({ error: bootstrap.status.error ?? 'vault-corrupt' })
      setPhase('error')
      return
    }
    if (bootstrap.status.state === 'locked') {
      setItems([])
      setPhase('locked')
      return
    }
    setItems(bootstrap.status.items ?? [])
    setPhase('ready')
  }, [])

  const runBootstrap = useCallback(async () => {
    try {
      const bootstrap = await window.passkeeper.bootstrap()
      applyBootstrap(bootstrap)
    } catch {
      setBootError({ error: 'vault-read-failed' })
      setPhase('error')
    }
  }, [applyBootstrap])

  useEffect(() => {
    void runBootstrap()
  }, [runBootstrap])

  const [systemDark, setSystemDark] = useState(() => {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
    } catch {
      return false
    }
  })

  useEffect(() => {
    let media: MediaQueryList
    try {
      media = window.matchMedia('(prefers-color-scheme: dark)')
    } catch {
      return
    }
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const effectiveTheme: EffectiveTheme =
    settings.themeMode === 'system' ? (systemDark ? 'dark' : 'light') : settings.themeMode

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.add('pk-theme-switching')
    root.dataset.theme = effectiveTheme
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove('pk-theme-switching')
      })
    })
  }, [effectiveTheme])

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>): Promise<boolean> => {
      const previous = settings
      setSettings({ ...settings, ...patch })
      try {
        const result = await window.passkeeper.updateSettings(patch)
        if (result.ok && result.settings) {
          setSettings(result.settings)
          return true
        }
      } catch {}
      setSettings(previous)
      showToast('保存失败')
      return false
    },
    [settings, showToast]
  )

  useEffect(
    () =>
      window.passkeeper.onMiniHidden(() => {
        setSettings((current) => ({ ...current, miniWidget: false, hideTray: false }))
      }),
    []
  )

  const handleToggleTheme = useCallback(() => {
    const next: ThemeMode = effectiveTheme === 'dark' ? 'light' : 'dark'
    void updateSettings({ themeMode: next })
  }, [effectiveTheme, updateSettings])

  useEffect(() => {
    return window.passkeeper.onCloseRequested(() => {
      setClosePromptOpen(true)
    })
  }, [])

  const pendingNavigateRef = useRef<NavigateTarget | null>(null)

  useEffect(() => {
    return window.passkeeper.onNavigate((target) => {
      hideRevealed()
      if (phase !== 'ready') {
        pendingNavigateRef.current = target
        return
      }
      if (target === 'settings') {
        setActiveView('settings')
        return
      }
      setActiveView(target === 'cards' ? 'cards' : 'vault')
    })
  }, [phase, hideRevealed, showToast])

  useEffect(() => {
    if (phase !== 'ready' || pendingNavigateRef.current === null) return
    const target = pendingNavigateRef.current
    pendingNavigateRef.current = null
    if (target === 'settings') {
      setActiveView('settings')
    } else if (target === 'cards') {
      setActiveView('cards')
    }
  }, [phase, showToast])

  const handleClosePromptCancel = useCallback(() => {
    setClosePromptOpen(false)
    window.passkeeper.cancelClosePrompt()
  }, [])

  const handleQuitFromPrompt = useCallback(
    (dontAsk: boolean) => {
      setClosePromptOpen(false)
      void (async () => {
        if (dontAsk) await updateSettings({ closeAction: 'quit' })
        window.passkeeper.quitApp()
      })()
    },
    [updateSettings]
  )

  const handleHideToTray = useCallback(
    (dontAsk: boolean) => {
      setClosePromptOpen(false)
      void (async () => {
        if (dontAsk) await updateSettings({ closeAction: 'tray' })
        window.passkeeper.hideToTray()
      })()
    },
    [updateSettings]
  )

  const handleUnlock = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const result = await window.passkeeper.unlock(password)
        if (result.ok && result.items) {
          setItems(result.items)
          setMode('password')
          setActiveView('vault')
          setPhase('ready')
          return { ok: true }
        }
        return { ok: false, error: result.error ?? 'UNLOCK_FAILED' }
      } catch {
        return { ok: false, error: 'UNLOCK_FAILED' }
      }
    },
    []
  )

  const handleModeChanged = useCallback(
    (nextMode: VaultMode, nextItems?: VaultItemSummary[]) => {
      hideRevealed()
      setMode(nextMode)
      if (nextItems) setItems(nextItems)
    },
    [hideRevealed]
  )

  const [sessionCounts, setSessionCounts] = useState<Map<string, number> | null>(null)
  useEffect(() => {
    if (activeView !== 'vault') setSessionCounts(null)
  }, [activeView])
  const cardItems = useMemo(
    () => (activeView === 'cards' ? items.filter((item) => item.card) : []),
    [activeView, items]
  )
  const displayItems = useMemo<PasswordItem[]>(
    () =>
      activeView !== 'vault'
        ? []
        : items
            .filter((item) => !item.card)
            .sort(
              (a, b) =>
                Number(b.favorite) - Number(a.favorite) ||
                (sessionCounts?.get(b.id) ?? b.copyCount ?? 0) -
                  (sessionCounts?.get(a.id) ?? a.copyCount ?? 0)
            )
            .map((item) => ({
              ...item,
              symbol: makeSymbol(item.title),
              tone: makeTone(item.title)
            })),
    [activeView, items, sessionCounts]
  )

  const normalizedQuery = query.trim().toLocaleLowerCase()
  const visibleItems = useMemo(
    () =>
      normalizedQuery
        ? displayItems.filter((item) => item.title.toLocaleLowerCase().includes(normalizedQuery))
        : displayItems,
    [displayItems, normalizedQuery]
  )
  const hasVisible = visibleItems.length > 0

  const handleViewChange = (next: ViewMode) => {
    if (next === settings.viewMode) return
    hideRevealed()
    void updateSettings({ viewMode: next })
  }

  const handleNavigate = (next: ActiveView) => {
    if (next === activeView) return
    hideRevealed()
    setActiveView(next)
  }

  const handleReveal = useCallback(
    (id: string) => {
      if (revealedRef.current?.id === id) {
        hideRevealed()
        return
      }
      void (async () => {
        try {
          const result = await window.passkeeper.getItem(id)
          if (!result.ok || !result.item) {
            showToast('无法读取密码')
            return
          }
          clearRevealTimer()
          const next: RevealedState = { id, password: result.item.password }
          revealedRef.current = next
          setRevealed(next)
          revealTimer.current = window.setTimeout(() => {
            revealTimer.current = null
            revealedRef.current = null
            setRevealed(null)
          }, 10_000)
        } catch {
          showToast('无法读取密码')
        }
      })()
    },
    [clearRevealTimer, hideRevealed, showToast]
  )

  const handleCopy = useCallback(
    (item: VaultItemSummary) => {
      if (revealedRef.current?.id === item.id) hideRevealed()
      if (!item.card)
        setSessionCounts((prev) =>
          prev?.has(item.id) ? prev : new Map(prev).set(item.id, item.copyCount ?? 0)
        )
      void (async () => {
        try {
          const result = await window.passkeeper.copyPassword(item.id)
          if (!result.ok) throw new Error('copy failed')
          const count = result.copyCount
          if (count !== undefined)
            setItems((current) =>
              current.map((i) =>
                i.id === item.id && count > (i.copyCount ?? 0) ? { ...i, copyCount: count } : i
              )
            )
          showToast(result.countSaved === false ? '已复制，复制次数未保存' : '已复制')
        } catch {
          showToast('复制失败')
        }
      })()
    },
    [hideRevealed, showToast]
  )

  const handleFavorite = useCallback(
    (id: string) => {
      const target = items.find((item) => item.id === id)
      if (!target) return
      const failure = target.favorite ? '取消收藏失败' : '收藏失败'
      void (async () => {
        try {
          const result = await window.passkeeper.setFavorite(id, !target.favorite)
          if (result.ok && result.items) {
            setItems(result.items)
          } else {
            showToast(failure)
          }
        } catch {
          showToast(failure)
        }
      })()
    },
    [items, showToast]
  )

  const handleSaveForm = useCallback(
    async (input: VaultItemInput): Promise<boolean> => {
      try {
        const result = editItem
          ? await window.passkeeper.updateItem(editItem.id, input)
          : await window.passkeeper.createItem(input)
        if (result.ok && result.items) {
          setItems(result.items)
          hideRevealed()
          showToast(editItem ? '已保存' : '已添加')
          return true
        }
        showToast('保存失败')
        return false
      } catch {
        showToast('保存失败')
        return false
      }
    },
    [editItem, hideRevealed, showToast]
  )

  const handleEdit = useCallback(
    (id: string) => {
      void (async () => {
        hideRevealed()
        try {
          const result = await window.passkeeper.getItem(id)
          if (result.ok && result.item) {
            setEditItem(result.item)
          } else {
            showToast('无法读取该条目')
          }
        } catch {
          showToast('无法读取该条目')
        }
      })()
    },
    [hideRevealed, showToast]
  )

  const handleDeleteRequest = useCallback(
    (item: PasswordItem) => {
      hideRevealed()
      setDeleting(item)
    },
    [hideRevealed]
  )

  const handleConfirmDelete = useCallback(async () => {
    if (!deleting || deleteBusy) return
    setDeleteBusy(true)
    try {
      const result = await window.passkeeper.removeItem(deleting.id)
      if (result.ok && result.items) {
        setItems(result.items)
        setDeleting(null)
        showToast('已删除')
      } else {
        showToast('删除失败')
      }
    } catch {
      showToast('删除失败')
    } finally {
      setDeleteBusy(false)
    }
  }, [deleteBusy, deleting, showToast])

  const closeDialog = (
    <ClosePromptDialog
      open={closePromptOpen}
      onCancel={handleClosePromptCancel}
      onQuit={handleQuitFromPrompt}
      onHideToTray={handleHideToTray}
    />
  )

  const modalOpen =
    addOpen ||
    editItem !== null ||
    deleting !== null ||
    closePromptOpen ||
    settingsModalOpen ||
    cardModalOpen

  useEffect(() => {
    window.passkeeper.setOverlayDimmed(modalOpen)
  }, [modalOpen])

  if (phase === 'loading') {
    return (
      <>
        <LoadingScreen />
        {closeDialog}
      </>
    )
  }

  if (phase === 'error') {
    return (
      <>
        <ErrorScreen
          error={bootError?.error ?? 'vault-corrupt'}
          onOpenFolder={() => void window.passkeeper.openDataFolder()}
          onQuit={() => window.passkeeper.quitApp()}
          onRetry={() => void runBootstrap()}
        />
        {closeDialog}
      </>
    )
  }

  if (phase === 'locked') {
    return (
      <>
        <UnlockScreen onUnlock={handleUnlock} />
        {closeDialog}
      </>
    )
  }

  return (
    <TooltipPrimitive.Provider delayDuration={420} skipDelayDuration={120}>
      <div className="pk-app">
        <Sidebar
          theme={effectiveTheme}
          activeView={activeView}
          onNavigate={handleNavigate}
          onToggleTheme={handleToggleTheme}
        />

        {activeView === 'cards' ? (
          <Suspense fallback={<main className="pk-main" aria-busy="true" />}>
            {' '}
            <CardsPage
              onFavorite={handleFavorite}
              onModalChange={setCardModalOpen}
              onCopy={handleCopy}
              items={cardItems}
              onItems={setItems}
              toast={showToast}
            />
          </Suspense>
        ) : activeView === 'settings' ? (
          <Suspense fallback={<main className="pk-main" aria-busy="true" />}>
            {' '}
            <SettingsPage
              settings={settings}
              mode={mode}
              vaultPath={vaultPath}
              version={version}
              onUpdateSettings={updateSettings}
              onItems={setItems}
              onModeChanged={handleModeChanged}
              onModalChange={setSettingsModalOpen}
              onToast={showToast}
            />
          </Suspense>
        ) : (
          <main className="pk-main">
            <div className="pk-titlebar" aria-hidden="true" />
            <div className="pk-main-inner">
              <TopBar
                view={settings.viewMode}
                onViewChange={handleViewChange}
                query={query}
                onQueryChange={setQuery}
                searchOpen={searchOpen}
                onSearchOpenChange={setSearchOpen}
                onAdd={() => {
                  hideRevealed()
                  setEditItem(null)
                  setAddOpen(true)
                }}
              />

              <div className="pk-scroll">
                {hasVisible ? (
                  <section className="pk-section" aria-label="密码列表">
                    <div className={settings.viewMode === 'cards' ? 'pk-grid' : 'pk-stack'}>
                      {visibleItems.map((item) => (
                        <PasswordEntry
                          view={settings.viewMode}
                          key={item.id}
                          item={item}
                          revealed={revealed?.id === item.id}
                          plaintext={revealed?.id === item.id ? revealed.password : null}
                          onReveal={handleReveal}
                          onCopy={handleCopy}
                          onFavorite={handleFavorite}
                          onEdit={handleEdit}
                          onDelete={handleDeleteRequest}
                        />
                      ))}
                    </div>
                  </section>
                ) : normalizedQuery ? (
                  <div className="pk-empty">
                    <div className="pk-empty-icon">
                      <SearchX size={24} strokeWidth={1.7} />
                    </div>
                    <p className="pk-empty-text">没有匹配的密码</p>
                    <button
                      type="button"
                      className="pk-btn pk-btn-soft"
                      onClick={() => setQuery('')}
                    >
                      清除搜索
                    </button>
                  </div>
                ) : (
                  <div className="pk-empty">
                    <p className="pk-empty-text">添加你的第一份密码</p>
                    <button
                      type="button"
                      className="pk-add-btn"
                      aria-label="新增密码"
                      onClick={() => {
                        hideRevealed()
                        setEditItem(null)
                        setAddOpen(true)
                      }}
                    >
                      <Plus size={20} strokeWidth={2} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </main>
        )}

        <AddDialog
          open={addOpen || editItem !== null}
          initial={editItem}
          onOpenChange={(open) => {
            if (!open) {
              setAddOpen(false)
              setEditItem(null)
            } else {
              setAddOpen(true)
            }
          }}
          onSave={handleSaveForm}
        />

        <ConfirmDialog
          open={deleting !== null}
          title="删除密码"
          description={deleting ? `确定删除「${deleting.title}」吗？删除后无法恢复` : ''}
          confirmLabel="删除"
          danger
          busy={deleteBusy}
          onOpenChange={(open) => {
            if (!open && !deleteBusy) setDeleting(null)
          }}
          onConfirm={() => void handleConfirmDelete()}
        />

        {closeDialog}
        <Toast message={toast?.text ?? null} toastKey={toast?.id ?? 0} />
      </div>
    </TooltipPrimitive.Provider>
  )
}
