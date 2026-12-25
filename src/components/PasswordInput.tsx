import { useState, type ComponentProps } from 'react'
import { Eye, EyeOff } from 'lucide-react'

interface VisibilityProps {
  label?: string
  visible: boolean
  className: string
  onToggle: () => void
  tabIndex?: number
  size?: number
}
export function VisibilityButton({
  label = '密码',
  visible,
  className,
  onToggle,
  tabIndex,
  size = 17
}: VisibilityProps) {
  const Icon = visible ? EyeOff : Eye
  return (
    <button
      type="button"
      className={className}
      aria-label={(visible ? '隐藏' : '显示') + label}
      aria-pressed={visible}
      onClick={onToggle}
      tabIndex={tabIndex}
    >
      <Icon size={size} strokeWidth={1.8} />
    </button>
  )
}
type PasswordInputProps = Omit<ComponentProps<'input'>, 'type'> & {
  toggleTabIndex?: number
  toggleLabel?: string
}

export function PasswordInput({ toggleTabIndex, toggleLabel, ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false)
  return (
    <>
      <input {...props} spellCheck={false} type={visible ? 'text' : 'password'} />
      <VisibilityButton
        label={toggleLabel}
        className="pk-input-eye"
        visible={visible}
        onToggle={() => setVisible((v) => !v)}
        tabIndex={toggleTabIndex}
      />
    </>
  )
}
