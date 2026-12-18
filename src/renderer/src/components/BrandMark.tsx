export function BrandMark({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M8.1 10.6V8.1a3.9 3.9 0 0 1 7.8 0v2.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect
        x="5.3"
        y="10.4"
        width="13.4"
        height="9.4"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <circle cx="12" cy="14.2" r="1.15" fill="currentColor" />
      <path d="M12 15v1.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
