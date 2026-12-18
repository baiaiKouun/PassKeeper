import type { Area } from 'react-easy-crop'
import { iconByteLength, isValidIconDataUrl } from '../../../shared/contracts'

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('image-load-failed'))
    image.src = src
  })
}

export async function cropToIconDataUrl(imageSrc: string, area: Area, size = 128): Promise<string> {
  if (area.width <= 0 || area.height <= 0) throw new Error('invalid-crop-area')
  const image = await loadImage(imageSrc)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas-unavailable')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.clearRect(0, 0, size, size)
  ctx.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, size, size)

  const qualities = [0.85, 0.75, 0.65, 0.55]
  for (const quality of qualities) {
    let dataUrl = canvas.toDataURL('image/webp', quality)
    if (!dataUrl.startsWith('data:image/webp;base64,')) {
      dataUrl = canvas.toDataURL('image/png')
    }
    if (isValidIconDataUrl(dataUrl) || iconByteLength(dataUrl) <= 64 * 1024) {
      if (isValidIconDataUrl(dataUrl)) return dataUrl
    }
  }
  throw new Error('icon-too-large')
}
