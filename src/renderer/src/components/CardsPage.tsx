import { useState, useEffect, useMemo, useRef } from 'react'
import { DndContext, DragOverlay, closestCenter } from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy } from '@dnd-kit/sortable'
import { useSortableItem } from './SortableItem'
import { useSortSensors } from './SortableSection'
import { HeartButton } from './ItemViews'
import type { ReactNode } from 'react'
import { Tooltip } from './Tooltip'
import { Dialog } from 'radix-ui'
import { Eye, EyeOff, Pencil, FlipHorizontal2, X, Trash2 } from 'lucide-react'
import {
  cardNumberText,
  type VaultItemInput,
  type CardInfo,
  type VaultItemFull,
  type VaultItemSummary
} from '../../../shared/contracts'
import { CardForm } from './CardForm'
import { bank, category, CardFace } from './CardFace'
import { TopBar } from './TopBar'
import '../styles/cards.css'
const groups = ['银行卡', '证件', '其他'] as const
function SortableCard({
  id,
  disabled,
  children
}: {
  id: string
  disabled: boolean
  children: ReactNode
}) {
  const { setNodeRef, style, isDragging, attributes, listeners } = useSortableItem(id, disabled)
  return (
    <article
      ref={setNodeRef}
      {...attributes}
      role="group"
      aria-roledescription="可排序卡片"
      onPointerDown={(event) => {
        if (event.target instanceof Element && !event.target.closest('button'))
          listeners?.onPointerDown?.(event)
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget) listeners?.onKeyDown?.(event)
      }}
      style={style}
      className={'wallet-tile pk-sortable' + (isDragging ? ' is-dragging' : '')}
    >
      {children}
    </article>
  )
}
interface Props {
  onFavorite: (id: string) => void
  onReorder: (active: string, over: string) => void
  onModalChange: (open: boolean) => void
  onCopy: (item: VaultItemSummary) => void
  items: VaultItemSummary[]
  onItems: (items: VaultItemSummary[]) => void
  toast: (s: string) => void
}
type Field = 'username' | 'password' | 'expiry' | 'cvv'

function displaySecret(field: Field, value: string) {
  if (field === 'password' && /^\d+$/.test(value)) {
    return value.replace(/(\d{4})(?=\d)/g, '$1 ')
  }
  return value
}
export function CardsPage({
  onFavorite,
  onReorder,
  onModalChange,
  items,
  onItems,
  toast,
  onCopy
}: Props) {
  const sensors = useSortSensors(3)
  const [dragging, setDragging] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<
    { mode: 'form'; item: VaultItemFull | null } | { mode: 'delete'; item: VaultItemSummary } | null
  >(null)
  const mode = dialog?.mode
  const openSequence = useRef(0)
  useEffect(() => {
    if (!mode) return
    onModalChange(true)
    return () => onModalChange(false)
  }, [mode, onModalChange])
  const [busy, setBusy] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [request, setRequest] = useState<{ id: string; field: 'username' | 'password' } | null>(
    null
  )
  const [flipped, flip] = useState<string | null>(null)
  const [backFields, setBackFields] = useState<Pick<CardInfo, 'expiry' | 'cvv'> | null>(null)
  useEffect(() => {
    if (!flipped) return
    let active = true
    window.passkeeper
      .getItem(flipped)
      .then(({ item }) => {
        if (!active) return
        if (!item?.card) throw new Error()
        setBackFields({ expiry: item.card.expiry, cvv: item.card.cvv })
      })
      .catch(() => {
        if (active) {
          flip(null)
          toast('无法读取卡片')
        }
      })
    return () => {
      active = false
    }
  }, [flipped, toast])
  const [plain, setPlain] = useState('')
  useEffect(() => {
    if (!request) return
    let active = true
    const hide = () => {
      setRequest(null)
      setPlain('')
    }
    const timer = setTimeout(hide, 10000)
    window.addEventListener('blur', hide)
    window.passkeeper
      .getItem(request.id)
      .then(({ item }) => {
        if (!active) return
        if (!item?.card) throw new Error()
        setPlain(item[request.field])
      })
      .catch(() => {
        if (active) {
          hide()
          toast('无法读取卡片')
        }
      })
    return () => {
      active = false
      clearTimeout(timer)
      window.removeEventListener('blur', hide)
    }
  }, [request, toast])
  function toggle(id: string, field: 'username' | 'password') {
    setPlain('')
    setRequest(request?.id === id && request.field === field ? null : { id, field })
  }
  function secret(i: VaultItemSummary, field: Field, label: string, available = true) {
    const identity = field === 'username' && i.card?.kind === '居民身份证'
    const direct = field === 'expiry' || field === 'cvv'
    const value = identity
      ? i.username
      : direct
        ? flipped === i.id
          ? backFields?.[field]
          : undefined
        : request?.id === i.id && request.field === field
          ? field === 'username'
            ? cardNumberText(plain, i.card!.kind, false)
            : plain
          : undefined
    if (!available || (direct && !value)) return null
    const shown = !!value
    async function copy() {
      if (!shown) return
      if (field === 'password') return onCopy(i)
      try {
        const result = await window.passkeeper.copyCardField(i.id, field)
        toast(result.ok ? '已复制' : '复制失败')
      } catch {
        toast('复制失败')
      }
    }
    return (
      <div className={field === 'username' && i.username.length > 19 ? 'long-number' : undefined}>
        {field !== 'username' && <span>{label}</span>}
        {shown ? (
          <Tooltip label={'点击复制' + label}>
            <button
              data-field={field}
              className="pk-secret-plain"
              aria-label={'点击复制' + label}
              onClick={copy}
            >
              {displaySecret(field, value)}
            </button>
          </Tooltip>
        ) : field === 'username' ? (
          <span className="wallet-value">{i.username}</span>
        ) : (
          <span className="pk-dots" aria-label={label + '已隐藏'}>
            {Array.from({ length: 8 }, (_, n) => (
              <i key={n} />
            ))}
          </span>
        )}
        {!direct && !identity && (
          <button
            className="wallet-eye"
            aria-label={(shown ? '隐藏' : '显示') + label}
            onClick={() => toggle(i.id, field)}
          >
            {shown ? <EyeOff /> : <Eye />}
          </button>
        )}
      </div>
    )
  }
  const grouped = useMemo(() => {
    const result: Record<(typeof groups)[number], VaultItemSummary[]> = {
      银行卡: [],
      证件: [],
      其他: []
    }
    const term = query.trim().toLowerCase()
    const compact = term.replace(/[ -]/g, '')
    for (const item of items) {
      if (!item.card) continue
      const { kind, issuer, finish } = item.card
      const group = category(kind)
      if (
        term &&
        ![item.title, group, kind, issuer, finish].some((text) =>
          text?.toLowerCase().includes(term)
        ) &&
        (!compact || !item.username.replaceAll(' ', '').toLowerCase().includes(compact))
      )
        continue
      result[group].push(item)
    }
    return result
  }, [items, query])
  function clearSecrets() {
    setRequest(null)
    setPlain('')
    setBackFields(null)
    flip(null)
  }
  function add() {
    openSequence.current++
    clearSecrets()
    setDialog({ mode: 'form', item: null })
  }
  function close() {
    openSequence.current++
    setDialog(null)
  }
  async function open(summary: VaultItemSummary, next: 'form' | 'delete') {
    const sequence = ++openSequence.current
    clearSecrets()
    if (next === 'delete') {
      setDialog({ mode: next, item: summary })
      return
    }
    try {
      const { item } = await window.passkeeper.getItem(summary.id)
      if (sequence !== openSequence.current) return
      if (!item?.card) return toast('无法读取卡片')
      setDialog({ mode: next, item })
    } catch {
      if (sequence === openSequence.current) toast('无法读取卡片')
    }
  }
  async function change(input?: VaultItemInput) {
    if (busy || !dialog) return
    setBusy(true)
    try {
      const api = window.passkeeper
      let result
      if (dialog.mode === 'delete') result = await api.removeItem(dialog.item.id)
      else if (input)
        result = dialog.item
          ? await api.updateItem(dialog.item.id, input)
          : await api.createItem(input)
      else return
      if (!result.ok || !result.items) return toast('操作失败')
      onItems(result.items)
      if (input) {
        setQuery('')
        setSearchOpen(false)
      }
      toast(input ? '已保存' : '已删除')
      close()
    } catch {
      toast('操作失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="pk-main">
      <div className="pk-titlebar" />
      <div className="pk-main-inner">
        <TopBar
          title="卡片"
          keepQuery
          query={query}
          onQueryChange={(value) => {
            clearSecrets()
            setQuery(value)
          }}
          searchOpen={searchOpen}
          onSearchOpenChange={setSearchOpen}
          onAdd={add}
        />
        <div className="pk-scroll wallet-shelves">
          {groups.map((name) => {
            const cards = grouped[name]
            const moving = dragging ? cards.find((card) => card.id === dragging) : undefined
            if (query.trim() && !cards.length) return null
            return (
              <section key={name} className="wallet-shelf" aria-label={name}>
                <header>
                  <h2>{name}</h2>
                  <span>{cards.length}</span>
                  <div />
                </header>
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragStart={({ active }) => {
                    clearSecrets()
                    setDragging(String(active.id))
                  }}
                  onDragCancel={() => setDragging(null)}
                  onDragEnd={({ active, over }) => {
                    setDragging(null)
                    if (over && active.id !== over.id) onReorder(String(active.id), String(over.id))
                  }}
                >
                  <SortableContext items={cards} strategy={rectSortingStrategy}>
                    <div className="wallet-grid">
                      {cards.map((i) => {
                        const card = i.card!
                        const hasCode = bank(card.kind) && card.hasCvv
                        const hasPassword = card.kind !== '居民身份证' && i.hasPassword
                        const hasBack = card.hasExpiry || hasCode || hasPassword
                        const back = hasBack && flipped === i.id
                        function side(reverse: boolean) {
                          return (
                            <div
                              className={reverse ? 'wallet-side reverse' : 'wallet-side'}
                              inert={reverse !== back}
                            >
                              <CardFace
                                card={card}
                                title={i.title}
                                numberText={i.username}
                                back={reverse}
                              >
                                {hasBack && (
                                  <button
                                    className="wallet-flip"
                                    aria-label={reverse ? '翻回正面' : '查看背面'}
                                    onClick={() => {
                                      clearSecrets()
                                      if (!reverse) flip(i.id)
                                    }}
                                  >
                                    <FlipHorizontal2 />
                                  </button>
                                )}
                                {!reverse && (
                                  <div className="wallet-actions">
                                    <HeartButton item={i} onFavorite={onFavorite} />
                                    <button aria-label="编辑卡片" onClick={() => open(i, 'form')}>
                                      <Pencil />
                                    </button>
                                    <button aria-label="删除卡片" onClick={() => open(i, 'delete')}>
                                      <Trash2 />
                                    </button>
                                  </div>
                                )}
                                <div className="wallet-secrets">
                                  {reverse ? (
                                    <>
                                      {secret(i, 'expiry', '有效期', card.hasExpiry)}
                                      {secret(i, 'cvv', '安全码', hasCode)}
                                      {secret(i, 'password', '密码', hasPassword)}
                                    </>
                                  ) : (
                                    secret(
                                      i,
                                      'username',
                                      category(card.kind) === '证件' ? '证件号码' : '卡号'
                                    )
                                  )}
                                </div>
                              </CardFace>
                            </div>
                          )
                        }
                        return (
                          <SortableCard id={i.id} key={i.id} disabled={!!query.trim() || busy}>
                            <div className={'wallet-turn' + (back ? ' flipped' : '')}>
                              {side(false)}
                              {hasBack && side(true)}
                            </div>
                          </SortableCard>
                        )
                      })}
                    </div>
                  </SortableContext>
                  <DragOverlay
                    className="wallet-drag-overlay"
                    dropAnimation={null}
                    adjustScale={false}
                  >
                    {moving?.card ? (
                      <CardFace
                        card={moving.card}
                        title={moving.title}
                        numberText={moving.username}
                      >
                        <div className="wallet-secrets">
                          <div className={moving.username.length > 19 ? 'long-number' : undefined}>
                            <span className="wallet-value">{moving.username}</span>
                          </div>
                        </div>
                      </CardFace>
                    ) : null}
                  </DragOverlay>
                </DndContext>
              </section>
            )
          })}
          {query.trim() && groups.every((name) => !grouped[name].length) && (
            <div className="wallet-empty">没有匹配的卡片</div>
          )}
        </div>
      </div>
      <Dialog.Root
        open={!!mode}
        onOpenChange={(v) => {
          if (!v && !busy) close()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="pk-dialog-overlay" />
          <Dialog.Content
            aria-describedby={undefined}
            className={
              'pk-dialog pk-dialog-form wallet-dialog ' + (mode === 'form' ? 'editing' : '')
            }
          >
            <div className="pk-dialog-head">
              <Dialog.Title className="pk-dialog-title">
                {mode === 'form' ? (dialog?.item ? '编辑卡片' : '新增卡片') : '删除卡片'}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button className="pk-icon-btn" aria-label="关闭">
                  <X size={18} />
                </button>
              </Dialog.Close>
            </div>
            {dialog?.mode === 'form' ? (
              <CardForm item={dialog.item} save={change} busy={busy} />
            ) : mode === 'delete' ? (
              <>
                <p>确定删除「{dialog?.item?.title}」吗？删除后无法恢复</p>
                <footer className="pk-dialog-actions">
                  <button className="pk-btn pk-btn-ghost" onClick={close}>
                    取消
                  </button>
                  <button disabled={busy} className="pk-btn pk-btn-danger" onClick={() => change()}>
                    删除
                  </button>
                </footer>
              </>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  )
}
