import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import type { PasswordItem, ViewMode } from '../types'
import { SortableItem } from './SortableItem'
import { PasswordCardView, PasswordRowView } from './ItemViews'

export function useSortSensors() {
  return useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 3 }
    }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
}
interface SortableSectionProps {
  items: PasswordItem[]
  view: ViewMode
  revealedId: string | null
  revealedPlain: string | null
  dragDisabled: boolean
  onDragStart: () => void
  onReveal: (id: string) => void
  onCopy: (item: PasswordItem) => void
  onFavorite: (id: string) => void
  onEdit: (id: string) => void
  onDelete: (item: PasswordItem) => void
  onReorder: (activeId: string, overId: string) => void
}

export function SortableSection({
  items,
  view,
  revealedId,
  revealedPlain,
  dragDisabled,
  onDragStart,
  onReveal,
  onCopy,
  onFavorite,
  onEdit,
  onDelete,
  onReorder
}: SortableSectionProps) {
  const [active, setActive] = useState<string | null>(null)
  const sensors = useSortSensors()
  const activeItem = active ? items.find((item) => item.id === active) : null
  const View = view === 'rows' ? PasswordRowView : PasswordCardView
  const handleDragEnd = (event: DragEndEvent) => {
    const { active: activeEvent, over } = event
    setActive(null)
    if (over && activeEvent.id !== over.id) {
      onReorder(String(activeEvent.id), String(over.id))
    }
  }

  const noop = () => undefined

  return (
    <section className={`pk-section ${active ? 'is-sorting' : ''}`} aria-label="密码列表">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={({ active }) => {
          onDragStart()
          setActive(String(active.id))
        }}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActive(null)}
      >
        <SortableContext
          items={items.map((item) => item.id)}
          strategy={view === 'cards' ? rectSortingStrategy : verticalListSortingStrategy}
        >
          <div className={view === 'cards' ? 'pk-grid' : 'pk-stack'}>
            {items.map((item) => (
              <SortableItem
                key={item.id}
                id={item.id}
                description="可排序密码"
                disabled={dragDisabled}
                className={view === 'cards' ? 'is-card' : ''}
              >
                <View
                  item={item}
                  revealed={revealedId === item.id}
                  plaintext={revealedId === item.id ? revealedPlain : null}
                  onReveal={onReveal}
                  onCopy={onCopy}
                  onFavorite={onFavorite}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              </SortableItem>
            ))}
          </div>
        </SortableContext>

        <DragOverlay className="pk-drag-overlay" dropAnimation={null} adjustScale={false}>
          {activeItem && (
            <View
              item={activeItem}
              revealed={false}
              onReveal={noop}
              onCopy={noop}
              onFavorite={noop}
              onEdit={noop}
              onDelete={noop}
            />
          )}
        </DragOverlay>
      </DndContext>
    </section>
  )
}
