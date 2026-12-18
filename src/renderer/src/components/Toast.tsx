interface ToastProps {
  message: string | null
  toastKey: number
}

export function Toast({ message, toastKey }: ToastProps) {
  if (!message) return null
  return (
    <div key={toastKey} className="pk-toast" role="status" aria-live="polite">
      {message}
    </div>
  )
}
