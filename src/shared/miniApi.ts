import type { EffectiveTheme } from './contracts'

export type MiniTarget = 'vault' | 'cards'

/** Visible capsule rect in renderer (CSS pixel) coordinates, relative to the widget window. */
export interface MiniRect {
  x: number
  y: number
  width: number
  height: number
}

export interface MiniState {
  theme: EffectiveTheme
  expanded: boolean
  expandRight: boolean
}

export interface MiniApi {
  setExpanded: (expanded: boolean) => void
  setPressing: (pressing: boolean) => void
  /** Hand the held drag to the native Windows move loop; resolves via `onDragEnded`. */
  startNativeDrag: (x: number, y: number) => void
  reportPillRect: (rect: MiniRect) => void
  open: (target: MiniTarget) => void
  getState: () => MiniState
  onTheme: (callback: (theme: EffectiveTheme) => void) => () => void
  onExpanded: (callback: (expanded: boolean, expandRight: boolean) => void) => () => void
  onDragEnded: (callback: () => void) => () => void
}
