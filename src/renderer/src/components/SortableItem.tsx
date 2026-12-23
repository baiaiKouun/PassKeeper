import type { ReactNode } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { SORT_TRANSITION } from '../lib/drag'

interface SortableItemProps {
  id: string
  disabled: boolean
  className?: string
  description: string
  children: ReactNode
}

export function SortableItem({
  id,
  disabled,
  className = '',
  description,
  children
}: SortableItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
    transition: SORT_TRANSITION
  })
  return (
    <article
      ref={setNodeRef}
      {...attributes}
      role="group"
      aria-roledescription={disabled ? undefined : description}
      onPointerDown={(event) => {
        if (
          !(event.target instanceof Element) ||
          !event.currentTarget.contains(event.target) ||
          event.target.closest('button, input, a, textarea, select, [role="menuitem"]')
        )
          return
        listeners?.onPointerDown?.(event)
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget) listeners?.onKeyDown?.(event)
      }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={['pk-sortable', className, isDragging && 'is-dragging'].filter(Boolean).join(' ')}
    >
      {children}
    </article>
  )
}
