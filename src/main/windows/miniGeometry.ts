import type { Display, Point } from 'electron'
import type { MiniRect } from '../../shared/miniApi'

export const WINDOW_WIDTH = 164
export const WINDOW_HEIGHT = 76
export type MiniDisplay = Pick<Display, 'id' | 'workArea'>
export type Placement = Point & { displayId: number; relativeX: number; relativeY: number }

export function anchor(position: Point): Point {
  return { x: position.x + WINDOW_WIDTH - WINDOW_HEIGHT / 2, y: position.y + WINDOW_HEIGHT / 2 }
}

export function place(position: Point, display: MiniDisplay): Placement {
  const { x, y, width, height } = display.workArea
  const dx = Math.max(0, width - WINDOW_WIDTH)
  const dy = Math.max(0, height - WINDOW_HEIGHT)
  const left = Math.max(0, Math.min(dx, Math.round(position.x - x)))
  const top = Math.max(0, Math.min(dy, Math.round(position.y - y)))
  return {
    x: x + left,
    y: y + top,
    displayId: display.id,
    relativeX: dx ? left / dx : 0,
    relativeY: dy ? top / dy : 0
  }
}

export function restore(
  saved: Partial<Placement> & Point,
  displays: MiniDisplay[],
  nearest: (point: Point) => MiniDisplay
): Placement {
  const display = displays.find((d) => d.id === saved.displayId)
  const { relativeX, relativeY } = saved
  if (
    display &&
    typeof relativeX === 'number' &&
    typeof relativeY === 'number' &&
    relativeX >= 0 &&
    relativeX <= 1 &&
    relativeY >= 0 &&
    relativeY <= 1
  ) {
    const area = display.workArea
    return place(
      {
        x: area.x + relativeX * (area.width - WINDOW_WIDTH),
        y: area.y + relativeY * (area.height - WINDOW_HEIGHT)
      },
      display
    )
  }
  return place(saved, nearest(anchor(saved)))
}

export function pointerState(cursor: Point, origin: Point, rect: MiniRect) {
  const dx = Math.abs(cursor.x - origin.x - rect.x - rect.width / 2)
  const dy = Math.abs(cursor.y - origin.y - rect.y - rect.height / 2)
  const radius = rect.height / 2
  const distance = Math.hypot(Math.max(0, dx - rect.width / 2 + radius), dy) - radius
  return { ignore: distance > 0, delay: distance <= 100 ? 12 : distance <= 400 ? 32 : 80 }
}
