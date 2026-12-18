import type { Display, Point } from 'electron'
import type { MiniRect } from '../../shared/miniApi'

const MARK_RADIUS = 24
const ACTIONS_WIDTH = 88
const SHADOW = 14
const HALF_WIDTH = MARK_RADIUS + ACTIONS_WIDTH + SHADOW
export const WINDOW_WIDTH = HALF_WIDTH * 2
export const WINDOW_HEIGHT = (MARK_RADIUS + SHADOW) * 2
const LEGACY_WIDTH = HALF_WIDTH + WINDOW_HEIGHT / 2
export type MiniDisplay = Pick<Display, 'id' | 'workArea'>
export type Placement = Point & {
  displayId: number
  centerRatio: number
  relativeY: number
  expandRight: boolean
}

export function anchor(position: Point): Point {
  return { x: position.x + HALF_WIDTH, y: position.y + WINDOW_HEIGHT / 2 }
}

export function place(position: Point, display: MiniDisplay, displays: MiniDisplay[]): Placement {
  const { x, y, width, height } = display.workArea
  const dy = Math.max(0, height - WINDOW_HEIGHT)
  const top = Math.max(0, Math.min(dy, Math.round(position.y - y)))
  const cy = y + top + WINDOW_HEIGHT / 2
  const neighbors = displays.filter(
    ({ id, workArea }) =>
      id !== display.id &&
      cy - MARK_RADIUS >= workArea.y &&
      cy + MARK_RADIUS <= workArea.y + workArea.height
  )
  const min = neighbors.some(({ workArea: a }) => a.x + a.width === x) ? 0 : MARK_RADIUS
  const max = width - (neighbors.some(({ workArea: a }) => a.x === x + width) ? 1 : MARK_RADIUS)
  const center = Math.max(min, Math.min(max, Math.round(anchor(position).x - x)))
  return {
    x: x + center - HALF_WIDTH,
    y: y + top,
    displayId: display.id,
    centerRatio: center / width,
    relativeY: dy ? top / dy : 0,
    expandRight: center < HALF_WIDTH
  }
}

export function restore(
  saved: Partial<Placement> & Point & { relativeX?: number },
  displays: MiniDisplay[],
  nearest: (point: Point) => MiniDisplay
): Placement {
  const display = displays.find((d) => d.id === saved.displayId)
  const { centerRatio, relativeX, relativeY } = saved
  if (display && typeof relativeY === 'number' && relativeY >= 0 && relativeY <= 1) {
    const area = display.workArea
    const y = area.y + relativeY * (area.height - WINDOW_HEIGHT)
    if (typeof centerRatio === 'number' && centerRatio >= 0 && centerRatio <= 1) {
      return place({ x: area.x + centerRatio * area.width - HALF_WIDTH, y }, display, displays)
    }
    if (typeof relativeX === 'number' && relativeX >= 0 && relativeX <= 1) {
      return place({ x: area.x + relativeX * (area.width - LEGACY_WIDTH), y }, display, displays)
    }
  }
  return place(saved, nearest(anchor(saved)), displays)
}

export function pointerState(cursor: Point, origin: Point, rect: MiniRect) {
  const dx = Math.abs(cursor.x - origin.x - rect.x - rect.width / 2)
  const dy = Math.abs(cursor.y - origin.y - rect.y - rect.height / 2)
  const radius = rect.height / 2
  const distance = Math.hypot(Math.max(0, dx - rect.width / 2 + radius), dy) - radius
  return { ignore: distance > 0, delay: distance <= 100 ? 12 : distance <= 400 ? 32 : 80 }
}
