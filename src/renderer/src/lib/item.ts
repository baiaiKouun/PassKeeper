import type { TileTone } from '../types'

const CONTENT_TONES: TileTone[] = ['sage', 'clay', 'slate', 'taupe', 'sand', 'plum']

export function makeSymbol(title: string): string {
  const trimmed = title.trim()
  if (!trimmed) return '?'
  const first = Array.from(trimmed)[0] ?? '?'
  return /[a-z]/i.test(first) ? first.toUpperCase() : first
}

export function makeTone(seed: string): TileTone {
  let hash = 0
  for (const char of seed) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  }
  return CONTENT_TONES[hash % CONTENT_TONES.length]
}
