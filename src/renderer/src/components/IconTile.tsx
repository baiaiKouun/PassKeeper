import type { TileTone } from '../types'

interface IconTileProps {
  symbol: string
  tone: TileTone
  icon?: string
  size?: 'md' | 'lg'
}

export function IconTile({ symbol, tone, icon, size = 'md' }: IconTileProps) {
  if (icon) {
    return (
      <span className={`pk-tile pk-tile-${size} pk-tile-has-icon`} aria-hidden="true">
        <img src={icon} alt="" draggable={false} />
      </span>
    )
  }
  return (
    <span className={`pk-tile pk-tile-${size} pk-tile-${tone}`} aria-hidden="true">
      {symbol}
    </span>
  )
}
