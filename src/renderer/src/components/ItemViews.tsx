import { Eye, EyeOff, Heart, Pencil, Trash2 } from 'lucide-react'
import type { PasswordItem } from '../types'
import { IconTile } from './IconTile'
import { SecretDisplay } from './SecretDisplay'

export interface ItemViewProps {
  item: PasswordItem
  revealed: boolean
  plaintext?: string | null
  onReveal: (id: string) => void
  onCopy: (item: PasswordItem) => void
  onFavorite: (id: string) => void
  onEdit: (id: string) => void
  onDelete: (item: PasswordItem) => void
}

export function HeartButton({
  item,
  onFavorite
}: {
  item: Pick<PasswordItem, 'id' | 'favorite'>
  onFavorite: (id: string) => void
}) {
  return (
    <button
      type="button"
      className={`pk-action-btn pk-heart ${item.favorite ? 'is-on' : ''}`}
      aria-label={item.favorite ? '取消收藏' : '收藏'}
      aria-pressed={item.favorite}
      onClick={() => onFavorite(item.id)}
    >
      <Heart size={18} strokeWidth={1.9} fill={item.favorite ? 'currentColor' : 'none'} />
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

function ItemActions({
  item,
  onEdit,
  onDelete,
  onReveal,
  revealed
}: Pick<ItemViewProps, 'item' | 'onEdit' | 'onDelete' | 'onReveal' | 'revealed'>) {
  return (
    <>
      <EyeButton item={item} revealed={revealed} onReveal={onReveal} />
      <button
        type="button"
        className="pk-action-btn"
        aria-label="编辑"
        onClick={() => onEdit(item.id)}
      >
        <Pencil size={17} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className="pk-action-btn pk-delete"
        aria-label="删除"
        onClick={() => onDelete(item)}
      >
        <Trash2 size={17} strokeWidth={1.8} />
      </button>
    </>
  )
}

export function PasswordRowView({
  item,
  revealed,
  plaintext,
  onReveal,
  onCopy,
  onFavorite,
  onEdit,
  onDelete
}: ItemViewProps) {
  return (
    <div className="pk-item pk-row">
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
        <ItemActions
          item={item}
          revealed={revealed}
          onReveal={onReveal}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </div>
    </div>
  )
}

export function PasswordCardView({
  item,
  revealed,
  plaintext,
  onReveal,
  onCopy,
  onFavorite,
  onEdit,
  onDelete
}: ItemViewProps) {
  return (
    <div className="pk-item pk-card">
      <div className="pk-card-top">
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
          <ItemActions
            item={item}
            revealed={revealed}
            onReveal={onReveal}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        </div>
      </div>
    </div>
  )
}
