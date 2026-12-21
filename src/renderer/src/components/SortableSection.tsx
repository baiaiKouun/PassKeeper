import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import type { PasswordItem, ViewMode } from '../types'
import { SORT_TRANSITION } from '../lib/drag'
import { SortablePassword } from './SortableItem'
import { PasswordCardView, PasswordRowView, StaticDragHandle } from './ItemViews'

export function useSortSensors(distance = 5) {
  return useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance }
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
  onReveal,
  onCopy,
  onFavorite,
  onEdit,
  onDelete,
  onReorder
}: SortableSectionProps) {
  const [active, setActive] = useState<{ id: string; width: number } | null>(null)

  const sensors = useSortSensors()
  const activeItem = active ? (items.find((item) => item.id === active.id) ?? null) : null

  const handleDragStart = (event: DragStartEvent) => {
    const initialRect = event.active.rect.current.initial
    const target = event.activatorEvent.target
    const element = target instanceof Element ? target.closest('.pk-sortable') : null
    const width = initialRect?.width || element?.getBoundingClientRect().width || 320
    setActive({ id: String(event.active.id), width })
  }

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
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActive(null)}
      >
        <SortableContext
          items={items.map((item) => item.id)}
          strategy={view === 'cards' ? rectSortingStrategy : verticalListSortingStrategy}
        >
          <div className={view === 'cards' ? 'pk-grid' : 'pk-stack'}>
            {items.map((item) => (
              <SortablePassword
                key={item.id}
                item={item}
                view={view}
                revealed={revealedId === item.id}
                plaintext={revealedId === item.id ? revealedPlain : null}
                dragDisabled={dragDisabled}
                onReveal={onReveal}
                onCopy={onCopy}
                onFavorite={onFavorite}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </div>
        </SortableContext>

        <DragOverlay dropAnimation={SORT_TRANSITION}>
          {activeItem ? (
            <div className="pk-drag-overlay" style={{ width: active?.width ?? 320 }}>
              {view === 'rows' ? (
                <PasswordRowView
                  item={activeItem}
                  revealed={revealedId === activeItem.id}
                  plaintext={revealedId === activeItem.id ? revealedPlain : null}
                  dragHandle={<StaticDragHandle />}
                  onReveal={noop}
                  onCopy={noop}
                  onFavorite={noop}
                  onEdit={noop}
                  onDelete={noop}
                />
              ) : (
                <PasswordCardView
                  item={activeItem}
                  revealed={revealedId === activeItem.id}
                  plaintext={revealedId === activeItem.id ? revealedPlain : null}
                  dragHandle={<StaticDragHandle />}
                  onReveal={noop}
                  onCopy={noop}
                  onFavorite={noop}
                  onEdit={noop}
                  onDelete={noop}
                />
              )}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </section>
  )
}
