import { describe, expect, it } from 'vitest'
import { anchor, place, restore, pointerState } from '../../src/main/windows/miniGeometry'

const left = { id: 1, workArea: { x: -1707, y: 84, width: 1707, height: 1067 } }
const primary = { id: 2, workArea: { x: 0, y: 0, width: 2048, height: 1104 } }
const right = { id: 3, workArea: { x: 2048, y: -14, width: 2048, height: 1153 } }

describe('mini window placement', () => {
  it('recovers legacy coordinates in a gap above a negative-coordinate monitor', () => {
    const next = restore({ x: -900, y: 0 }, [primary, left, right], (point) => {
      expect(point).toEqual({ x: -774, y: 38 })
      return left
    })
    expect(next).toMatchObject({ x: -900, y: 84, displayId: 1 })
  })

  it('uses the visible mark at a screen boundary and avoids the taskbar', () => {
    expect(anchor({ x: 1960, y: 200 })).toEqual({ x: 2086, y: 238 })
    expect(place({ x: 1960, y: 200 }, right)).toMatchObject({ x: 2048, y: 200 })
    expect(place({ x: 1200, y: 1150 }, primary)).toMatchObject({ x: 1200, y: 1028 })
    expect(place({ x: 2600, y: -14 }, right)).toMatchObject({ x: 2600, y: -14 })
  })

  it('restores relative position after scaling and clamps after unplugging', () => {
    const stored = place({ x: 1884, y: 514 }, primary)
    const smaller = { id: 2, workArea: { x: -1000, y: 10, width: 1000, height: 800 } }
    const moved = restore(stored, [smaller, left], () => left)
    expect(moved).toMatchObject({ x: -164, y: 372, displayId: 2 })
    expect(restore(moved, [right], () => right)).toMatchObject({ x: 2048, y: 372, displayId: 3 })
  })

  it('accepts zero coordinates and ignores malformed ratios', () => {
    expect(
      restore(
        { x: 0, y: 0, displayId: 2, relativeX: Infinity, relativeY: 1 },
        [primary],
        () => primary
      )
    ).toMatchObject({ x: 0, y: 0 })
  })
})

describe('mini pointer', () => {
  const pill = { x: 102, y: 14, width: 48, height: 48 }
  const origin = { x: -500, y: 100 }
  it('passes clicks through transparent corners and recognizes an expanded pill', () => {
    expect(pointerState({ x: -398, y: 114 }, origin, pill).ignore).toBe(true)
    expect(pointerState({ x: -374, y: 138 }, origin, pill).ignore).toBe(false)
    expect(pointerState({ x: -460, y: 138 }, origin, { ...pill, x: 14, width: 136 }).ignore).toBe(
      false
    )
  })
  it('polls less often away from the mini window', () => {
    const delay = (x: number) => pointerState({ x, y: 138 }, origin, pill).delay
    expect(delay(1200)).toBeGreaterThan(delay(-100))
    expect(delay(-100)).toBeGreaterThan(delay(-374))
  })
})
