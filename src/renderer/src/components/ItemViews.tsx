import { useState, type ReactNode } from 'react'
import { DropdownMenu } from 'radix-ui'
import { Ellipsis, Eye, EyeOff, GripVertical, Heart, Pencil, Trash2 } from 'lucide-react'
import type { PasswordItem } from '../types'
import { IconTile } from './IconTile'
import { SecretDisplay } from './SecretDisplay'

export interface ItemViewProps {
  item: PasswordItem
  revealed: boolean
  plaintext?: string | null
  dragHandle: ReactNode
  onReveal: (id: string) => void
  onCopy: (item: PasswordItem) => void
  onFavorite: (id: string) => void
  onEdit: (id: string) => void
  onDelete: (item: PasswordItem) => void
}

export function StaticDragHandle() {
  return (
    <span className="pk-drag pk-drag-static" aria-hidden="true">
      <GripVertical size={16} strokeWidth={1.8} />
    </span>
  )
}

export function HeartButton({
  item,
  onFavorite
}: {
  item: Pick<PasswordItem, 'id' | 'favorite'>
  onFavorite: (id: string) => void
}) {
  const [pulse, setPulse] = useState(0)

  return (
    <button
      type="button"
      className={`pk-action-btn pk-heart ${item.favorite ? 'is-on' : ''}`}
      aria-label={item.favorite ? '取消收藏' : '收藏'}
      aria-pressed={item.favorite}
      onClick={() => {
        setPulse((value) => value + 1)
        onFavorite(item.id)
      }}
    >
      <span key={pulse} className={pulse > 0 ? 'pk-heart-pop' : undefined}>
        <Heart size={18} strokeWidth={1.9} fill={item.favorite ? 'currentColor' : 'none'} />
      </span>
    </button>
  )
}

function EyeButton({
  item,
  revealed,
  onReveal
}: Pick<ItemViewProps, 'item' | 'revealed' | 'onReveal'>) {
  if (!item.hasPassword) return null
  return (
    <button
      type="button"
      className={`pk-action-btn ${revealed ? 'is-active' : ''}`}
      aria-label={revealed ? '隐藏密码' : '显示密码'}
      aria-pressed={revealed}
      onClick={() => onReveal(item.id)}
    >
      {revealed ? <EyeOff size={18} strokeWidth={1.8} /> : <Eye size={18} strokeWidth={1.8} />}
    </button>
  )
}

function MoreButton({
  item,
  onEdit,
  onDelete,
  onOpenChange
}: Pick<ItemViewProps, 'item' | 'onEdit' | 'onDelete'> & {
  onOpenChange: (open: boolean) => void
}) {
  return (
    <DropdownMenu.Root modal={false} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="pk-action-btn" aria-label="更多操作">
          <Ellipsis size={18} strokeWidth={1.8} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="pk-menu" sideOffset={6} align="end" collisionPadding={8}>
          <DropdownMenu.Item className="pk-menu-item" onSelect={() => onEdit(item.id)}>
            <Pencil size={15} strokeWidth={1.8} aria-hidden="true" />
            编辑
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="pk-menu-sep" />
          <DropdownMenu.Item className="pk-menu-item is-danger" onSelect={() => onDelete(item)}>
            <Trash2 size={15} strokeWidth={1.8} aria-hidden="true" />
            删除
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export function PasswordRowView({
  item,
  revealed,
  plaintext,
  dragHandle,
  onReveal,
  onCopy,
  onFavorite,
  onEdit,
  onDelete
}: ItemViewProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className={`pk-item pk-row ${menuOpen ? 'is-menu-open' : ''}`}>
      {dragHandle}
      <IconTile symbol={item.symbol} tone={item.tone} icon={item.icon} size="md" />
      <div className="pk-item-text">
        <div className="pk-item-title">{item.title}</div>
        <div className="pk-item-user">{item.username || '—'}</div>
      </div>
      <div className="pk-row-secret">
        <SecretDisplay
          hasPassword={item.hasPassword}
          revealed={revealed}
          plaintext={plaintext}
          onCopy={() => onCopy(item)}
        />
      </div>
      <div className="pk-row-actions">
        <HeartButton item={item} onFavorite={onFavorite} />
        <EyeButton item={item} revealed={revealed} onReveal={onReveal} />
        <MoreButton item={item} onEdit={onEdit} onDelete={onDelete} onOpenChange={setMenuOpen} />
      </div>
    </div>
  )
}

export function PasswordCardView({
  item,
  revealed,
  plaintext,
  dragHandle,
  onReveal,
  onCopy,
  onFavorite,
  onEdit,
  onDelete
}: ItemViewProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className={`pk-item pk-card ${menuOpen ? 'is-menu-open' : ''}`}>
      <div className="pk-card-top">
        {dragHandle}
        <IconTile symbol={item.symbol} tone={item.tone} icon={item.icon} size="lg" />
        <div className="pk-item-text">
          <div className="pk-item-title">{item.title}</div>
          <div className="pk-item-user">{item.username || '—'}</div>
        </div>
        <HeartButton item={item} onFavorite={onFavorite} />
      </div>
      <div className="pk-card-bottom">
        <SecretDisplay
          hasPassword={item.hasPassword}
          revealed={revealed}
          plaintext={plaintext}
          onCopy={() => onCopy(item)}
        />
        <div className="pk-card-actions">
          <EyeButton item={item} revealed={revealed} onReveal={onReveal} />
          <MoreButton item={item} onEdit={onEdit} onDelete={onDelete} onOpenChange={setMenuOpen} />
        </div>
      </div>
    </div>
  )
}
