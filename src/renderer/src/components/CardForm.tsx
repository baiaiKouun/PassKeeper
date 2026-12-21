import { useState, type FormEvent } from 'react'
import { Dialog, Select } from 'radix-ui'
import { Check, ChevronDown, Eye, EyeOff } from 'lucide-react'
import {
  cardKinds,
  cardNumberText,
  validCardExpiry,
  cardFinishes,
  type VaultItemInput,
  type CardInfo,
  type VaultItemFull
} from '../../../shared/contracts'
import { bank, category, banks, bankNames, CardFace, type Kind } from './CardFace'
function Choice({
  label,
  options,
  value,
  change
}: {
  label: string
  options: readonly string[]
  value: string
  change: (value: string) => void
}) {
  return (
    <div className="wallet-choice">
      {label}
      <Select.Root value={value} onValueChange={change}>
        <Select.Trigger className="pk-input" aria-label={label}>
          <Select.Value />
          <Select.Icon>
            <ChevronDown size={16} />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={5}
            collisionPadding={12}
            className="pk-menu wallet-options"
          >
            <Select.Viewport>
              {options.map((option) => (
                <Select.Item key={option} value={option} className="pk-menu-item">
                  <Select.ItemText>{option}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check size={15} />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  )
}
export function CardForm({
  item,
  save,
  busy
}: {
  item: VaultItemFull | null
  save: (input: VaultItemInput) => void
  busy: boolean
}) {
  const [finish, setFinish] = useState<NonNullable<CardInfo['finish']>>(
    item?.card?.finish ?? '银行默认'
  )
  const [kind, setKind] = useState<Kind>(item?.card?.kind ?? '储蓄卡')
  const issuer = item?.card?.issuer ?? '招商银行'
  const [selected, select] = useState(
    !bank(kind) ? '招商银行' : Object.hasOwn(banks, issuer) ? issuer : '其他银行'
  )
  const [customBank, setCustomBank] = useState(
    item?.card && bank(kind) && !Object.hasOwn(banks, issuer) ? issuer : ''
  )
  const [otherName, setOtherName] = useState(kind === '其他' ? issuer : '')
  const custom = bank(kind) ? customBank : otherName
  const setCustom = bank(kind) ? setCustomBank : setOtherName
  const identity = kind === '居民身份证'
  const existingIdentity = item?.card?.kind === '居民身份证'
  const [holder, setHolder] = useState(existingIdentity ? (item.card?.holder ?? '') : '')
  const [alias, setAlias] = useState(item?.title === issuer ? '' : (item?.title ?? ''))
  const [number, setNumber] = useState(item?.username ?? '')
  const [password, setPassword] = useState(existingIdentity ? '' : (item?.password ?? ''))
  const [code, setCode] = useState(item?.card?.cvv ?? '')
  const [expiryDrafts, setExpiryDrafts] = useState({
    bank: bank(kind) ? (item?.card?.expiry ?? '').replace(/^(\d{2})(\d{2})$/, '$1/$2') : '',
    other: bank(kind) ? '' : (item?.card?.expiry ?? '')
  })
  const [visible, reveal] = useState(false)
  const [error, setError] = useState('')
  const needsIssuer = bank(kind) ? selected === '其他银行' : category(kind) !== '证件'
  const name = needsIssuer ? custom.trim() : bank(kind) ? selected : kind
  const title = identity ? (existingIdentity ? item.title : name) : alias.trim() || name
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const read = (key: string) => String(data.get(key) ?? '')
    if (!name) return setError(bank(kind) ? '请输入银行名称' : '请输入卡片名称')
    if (!number.trim())
      return setError('请输入' + (category(kind) === '证件' ? '证件号码' : '卡号'))
    const expiry = read('expiry').trim()
    if (!validCardExpiry(kind, expiry)) return setError('请输入有效期（月/年）')
    const cvv = bank(kind) ? code : ''
    if (cvv && !/^\d{3}$/.test(cvv)) return setError('请输入三位数字安全码')
    save({
      title,
      username: number.trim(),
      url: '',
      password: identity ? (existingIdentity ? item.password : '') : password,
      notes: read('notes'),
      card: {
        kind,
        finish: bank(kind) ? finish : undefined,
        issuer: name,
        holder: identity ? holder.trim() : (item?.card?.holder ?? ''),
        expiry,
        cvv: cvv || undefined
      }
    })
  }
  return (
    <form noValidate className="wallet-form" onSubmit={submit} autoComplete="off">
      <div>
        <CardFace
          card={{ kind, finish, issuer: name || kind }}
          title={title || kind}
          numberText={
            number.trim()
              ? cardNumberText(number.trim(), kind, true)
              : identity
                ? '证件号码'
                : '•••• •••• •••• ••••'
          }
        />
        <Choice
          label="卡片类型"
          options={cardKinds}
          value={kind}
          change={(v) => {
            reveal(false)
            setKind(v as Kind)
            setError('')
          }}
        />
        <div className="wallet-options-row">
          <div className={bank(kind) && needsIssuer ? 'wallet-pair' : undefined}>
            {bank(kind) && (
              <Choice
                label="发卡银行"
                options={bankNames}
                value={selected}
                change={(v) => {
                  select(v)
                  setError('')
                }}
              />
            )}
            {needsIssuer && (
              <label>
                {bank(kind) ? '银行名称' : '卡片名称'}
                <input
                  className="pk-input"
                  maxLength={60}
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                />
              </label>
            )}
          </div>
          {bank(kind) && (
            <div className="wallet-finishes">
              {cardFinishes.map((f) => (
                <button
                  type="button"
                  key={f}
                  aria-pressed={finish === f}
                  onClick={() => setFinish(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div>
        <div className="wallet-identity">
          {identity ? (
            <label>
              姓名
              <input
                className="pk-input"
                name="holder"
                value={holder}
                onChange={(e) => setHolder(e.target.value)}
                maxLength={60}
              />
            </label>
          ) : (
            <label>
              别名（可选）
              <input
                className="pk-input"
                maxLength={120}
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
              />
            </label>
          )}
          <label>
            {category(kind) === '证件' ? '证件号码' : '卡号'}
            <input
              className="pk-input"
              required
              aria-required="true"
              maxLength={200}
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              spellCheck={false}
            />
          </label>
          <div className={bank(kind) ? 'wallet-pair' : undefined}>
            <label>
              有效期
              <input
                className="pk-input"
                name="expiry"
                inputMode={bank(kind) ? 'numeric' : undefined}
                placeholder={bank(kind) ? 'MM/YY' : undefined}
                maxLength={bank(kind) ? 5 : 32}
                onChange={(e) => {
                  if (!bank(kind)) {
                    const other = e.currentTarget.value
                    setExpiryDrafts((d) => ({ ...d, other }))
                    return
                  }
                  const input = e.currentTarget
                  const pos = input.selectionStart ?? input.value.length
                  const before = input.value.slice(0, pos).replace(/\D/g, '').length
                  const digits = input.value.replace(/\D/g, '').slice(0, 4)
                  input.value =
                    digits.length > 2 ? digits.slice(0, 2) + '/' + digits.slice(2) : digits
                  const formatted = input.value
                  setExpiryDrafts((d) => ({ ...d, bank: formatted }))
                  const caret = before + (before > 2 ? 1 : 0)
                  input.setSelectionRange(caret, caret)
                }}
                value={bank(kind) ? expiryDrafts.bank : expiryDrafts.other}
              />
            </label>
            {bank(kind) && (
              <label>
                安全码
                <input
                  className="pk-input"
                  type="password"
                  name="cvv"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={3}
                  placeholder="三位数"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
            )}
          </div>
        </div>
        {!identity && (
          <div>
            <label htmlFor="wallet-password">密码（可选）</label>
            <div className="pk-password-wrap">
              <input
                id="wallet-password"
                className="pk-input pk-input-password"
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={1024}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                className="pk-input-eye"
                type="button"
                aria-label={visible ? '隐藏密码' : '显示密码'}
                onClick={() => reveal(!visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>
        )}
        <label className={identity ? 'wallet-id-notes' : undefined}>
          备注
          <textarea
            name="notes"
            className="pk-input"
            rows={2}
            maxLength={2000}
            defaultValue={item?.notes}
          />
        </label>
      </div>
      <footer className="pk-dialog-actions">
        {error && (
          <p role="alert" className="pk-form-error">
            {error}
          </p>
        )}
        <Dialog.Close asChild>
          <button type="button" className="pk-btn pk-btn-ghost">
            取消
          </button>
        </Dialog.Close>
        <button disabled={busy} className="pk-btn pk-btn-primary">
          {busy ? '保存中…' : '保存'}
        </button>
      </footer>
    </form>
  )
}
