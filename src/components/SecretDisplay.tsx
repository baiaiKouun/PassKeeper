import { Tooltip } from './Tooltip'

interface CopyValueProps {
  label: string
  value: string
  field?: string
  onCopy: () => void
}

export function CopyValue({ label, value, field, onCopy }: CopyValueProps) {
  const hint = '点击复制' + label
  return (
    <Tooltip label={hint}>
      <button
        type="button"
        className="pk-secret-plain"
        data-field={field}
        aria-label={hint}
        onClick={onCopy}
      >
        {value}
      </button>
    </Tooltip>
  )
}

interface SecretDisplayProps {
  hasPassword: boolean
  revealed: boolean
  plaintext?: string | null
  onCopy: () => void
}

export function SecretDisplay({ hasPassword, revealed, plaintext, onCopy }: SecretDisplayProps) {
  if (!hasPassword) return <span className="pk-item-user">未设置密码</span>
  if (revealed && plaintext != null) {
    return <CopyValue label="密码" value={plaintext} onCopy={onCopy} />
  }

  return <HiddenValue label="密码" />
}

export function HiddenValue({ label }: { label: string }) {
  return (
    <span className="pk-dots" role="img" aria-label={label + '已隐藏'}>
      {Array.from({ length: 8 }, (_, index) => (
        <i key={index} />
      ))}
    </span>
  )
}
