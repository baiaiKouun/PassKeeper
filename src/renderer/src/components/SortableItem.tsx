import type { CSSProperties } from 'react'
import { GripVertical } from 'lucide-react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { PasswordItem, ViewMode } from '../types'
import { SORT_TRANSITION } from '../lib/drag'
import { PasswordCardView, PasswordRowView } from './ItemViews'

export function useSortableItem(id: string, dragDisabled: boolean) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({
    id,
    disabled: dragDisabled,
    transition: SORT_TRANSITION
  })

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: transition ?? undefined
  }

  return { setNodeRef, style, isDragging, attributes, listeners, setActivatorNodeRef }
}
interface SortablePasswordProps {
  item: PasswordItem
  view: ViewMode
  revealed: boolean
  plaintext?: string | null
  dragDisabled: boolean
  onReveal: (id: string) => void
  onCopy: (item: PasswordItem) => void
  onFavorite: (id: string) => void
  onEdit: (id: string) => void
  onDelete: (item: PasswordItem) => void
}

export function SortablePassword({
  item,
  view,
  revealed,
  plaintext,
  dragDisabled,
  onReveal,
  onCopy,
  onFavorite,
  onEdit,
  onDelete
}: SortablePasswordProps) {
  const { setNodeRef, style, isDragging, attributes, listeners, setActivatorNodeRef } =
    useSortableItem(item.id, dragDisabled)
  const dragHandle = (
    <button
      ref={setActivatorNodeRef}
      type="button"
      {...attributes}
      {...(listeners ?? {})}
      className={`pk-drag ${dragDisabled ? 'is-disabled' : ''}`}
      aria-label={dragDisabled ? '清除搜索后可拖动排序' : '拖动排序'}
    >
      <GripVertical size={16} strokeWidth={1.8} aria-hidden="true" />
    </button>
  )

  const sharedProps = {
    item,
    revealed,
    plaintext,
    dragHandle,
    onReveal,
    onCopy,
    onFavorite,
    onEdit,
    onDelete
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`pk-sortable ${view === 'cards' ? 'is-card' : ''} ${isDragging ? 'is-dragging' : ''}`}
    >
      {view === 'rows' ? (
        <PasswordRowView {...sharedProps} />
      ) : (
        <PasswordCardView {...sharedProps} />
      )}
    </div>
  )
}
