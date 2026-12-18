import { Tooltip } from './Tooltip'

interface SecretDisplayProps {
  revealed: boolean
  plaintext?: string | null
  onCopy: () => void
}

export function SecretDisplay({ revealed, plaintext, onCopy }: SecretDisplayProps) {
  if (revealed && plaintext != null) {
    return (
      <Tooltip label="点击复制密码">
        <button
          type="button"
          className="pk-secret-plain"
          aria-label="点击复制密码"
          onClick={onCopy}
        >
          {plaintext}
        </button>
      </Tooltip>
    )
  }

  return (
    <span className="pk-dots" role="img" aria-label="密码已隐藏">
      {Array.from({ length: 8 }, (_, index) => (
        <i key={index} />
      ))}
    </span>
  )
}
