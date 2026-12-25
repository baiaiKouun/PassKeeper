import { Heart, Pencil, Trash2 } from 'lucide-react'
import type { VaultItemSummary } from '../shared/contracts'

export function HeartButton({
  item,
  onFavorite
}: {
  item: Pick<VaultItemSummary, 'id' | 'favorite'>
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

interface EntryActionsProps {
  card?: boolean
  onEdit: () => void
  onDelete: () => void
}
export function EntryActions({ card = false, onEdit, onDelete }: EntryActionsProps) {
  const suffix = card ? '卡片' : ''
  return (
    <>
      <button
        type="button"
        className={card ? undefined : 'pk-action-btn'}
        aria-label={'编辑' + suffix}
        onClick={onEdit}
      >
        <Pencil size={17} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={card ? undefined : 'pk-action-btn pk-delete'}
        aria-label={'删除' + suffix}
        onClick={onDelete}
      >
        <Trash2 size={17} strokeWidth={1.8} />
      </button>
    </>
  )
}
