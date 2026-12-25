import { HeartButton, EntryActions } from './EntryActions'
import { VisibilityButton } from './PasswordInput'
import type { PasswordItem, ViewMode } from '../types'
import { IconTile } from './IconTile'
import { SecretDisplay } from './SecretDisplay'

interface ItemViewProps {
  view: ViewMode
  item: PasswordItem
  revealed: boolean
  plaintext?: string | null
  onReveal: (id: string) => void
  onCopy: (item: PasswordItem) => void
  onFavorite: (id: string) => void
  onEdit: (id: string) => void
  onDelete: (item: PasswordItem) => void
}

export function PasswordEntry({
  view,
  item,
  revealed,
  plaintext,
  onReveal,
  onCopy,
  onFavorite,
  onEdit,
  onDelete
}: ItemViewProps) {
  const grid = view === 'cards'
  const details = (
    <>
      <IconTile symbol={item.symbol} tone={item.tone} icon={item.icon} size={grid ? 'lg' : 'md'} />
      <div className="pk-item-text">
        <div className="pk-item-title">{item.title}</div>
        <div className="pk-item-user">{item.username || '—'}</div>
      </div>
    </>
  )
  const favorite = <HeartButton item={item} onFavorite={onFavorite} />
  const secret = (
    <SecretDisplay
      hasPassword={item.hasPassword}
      revealed={revealed}
      plaintext={plaintext}
      onCopy={() => onCopy(item)}
    />
  )
  const actions = (
    <>
      {item.hasPassword && (
        <VisibilityButton
          className={revealed ? 'pk-action-btn is-active' : 'pk-action-btn'}
          visible={revealed}
          size={18}
          onToggle={() => onReveal(item.id)}
        />
      )}
      <EntryActions onEdit={() => onEdit(item.id)} onDelete={() => onDelete(item)} />
    </>
  )
  if (grid)
    return (
      <div className="pk-item pk-card">
        <div className="pk-card-top">
          {details}
          {favorite}
        </div>
        <div className="pk-card-bottom">
          {secret}
          <div className="pk-card-actions">{actions}</div>
        </div>
      </div>
    )
  return (
    <div className="pk-item pk-row">
      {details}
      <div className="pk-row-secret">{secret}</div>
      <div className="pk-row-actions">
        {favorite}
        {actions}
      </div>
    </div>
  )
}
