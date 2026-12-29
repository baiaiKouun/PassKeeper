import { useEffect, useState } from 'react'

interface ToastProps {
  message: string | null
  toastKey: number
}

export function Toast({ message, toastKey }: ToastProps) {
  const [current, setCurrent] = useState<ToastProps | null>(null)
  const leaving = current !== null && (message === null || toastKey !== current.toastKey)

  useEffect(() => {
    if (!current && message) setCurrent({ message, toastKey })
  }, [current, message, toastKey])

  if (!current) return null
  return (
    <div
      key={current.toastKey}
      className={leaving ? 'pk-toast is-leaving' : 'pk-toast'}
      role="status"
      aria-live="polite"
      onAnimationEnd={(event) => {
        if (event.animationName === 'toast-out') setCurrent(null)
      }}
    >
      {current.message}
    </div>
  )
}
