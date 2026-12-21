import type { ReactNode } from 'react'
import { CreditCard, IdCard, Landmark, ContactRound } from 'lucide-react'
import type { CardInfo } from '../../../shared/contracts'
export const banks: Record<string, string> = {
  招商银行: '#a64150',
  工商银行: '#424854',
  建设银行: '#145599',
  农业银行: '#087866',
  中国银行: '#902b40',
  交通银行: '#28549b',
  邮储银行: '#34784b',
  中信银行: '#a53432',
  光大银行: '#694483',
  民生银行: '#27758b',
  兴业银行: '#365aa0',
  浦发银行: '#233f75',
  平安银行: '#ba5725',
  广发银行: '#8b3947',
  华夏银行: '#92433e',
  浙商银行: '#994929',
  北京银行: '#974238',
  上海银行: '#32548b',
  江苏银行: '#205a86',
  宁波银行: '#aa562f',
  南京银行: '#96434b',
  杭州银行: '#25679b',
  农村商业银行: '#52745c',
  其他银行: '#456558'
}
export type Kind = CardInfo['kind']
export const bank = (k: Kind) => k === '储蓄卡' || k === '信用卡'
export const category = (k: Kind) => (bank(k) ? '银行卡' : k === '居民身份证' ? '证件' : k)

type FaceInfo = Pick<CardInfo, 'kind' | 'issuer' | 'finish'>
export const bankNames = Object.keys(banks)
const waves = Array.from({ length: 4 }, (_, wave) => (
  <svg className="wallet-waves" viewBox="0 0 320 200" preserveAspectRatio="none" aria-hidden="true">
    {Array.from({ length: 24 }, (_, i) => (
      <path
        key={i}
        d={`M -20 ${100 + i * 5} C ${120 + wave * 25} ${330 - i * 5} ${190 - wave * 38} ${20 + i * 8} 350 ${36 + wave * 20 + i * 3}`}
      />
    ))}
  </svg>
))
export function CardFace({
  card,
  title,
  numberText,
  back = false,
  children
}: {
  card: FaceInfo
  title: string
  numberText: string
  back?: boolean
  children?: ReactNode
}) {
  const { kind, issuer } = card
  const isBank = bank(kind)
  const finish = isBank ? card.finish : undefined
  const light = kind === '居民身份证' || finish === '白金卡'
  const color =
    finish === '金卡'
      ? '#a6762d'
      : finish === '白金卡'
        ? '#bdc6cf'
        : finish === '黑卡'
          ? '#212428'
          : isBank
            ? Object.hasOwn(banks, issuer)
              ? banks[issuer]
              : banks.其他银行
            : kind === '居民身份证'
              ? '#c3dbee'
              : '#436958'
  const Icon = isBank ? Landmark : light ? IdCard : CreditCard
  const wave = isBank ? Math.max(0, bankNames.indexOf(issuer)) % 4 : 1
  return (
    <div
      className={
        'wallet-face' +
        (light ? ' pale' : '') +
        (children ? ' interactive' : '') +
        (back ? ' back' : '')
      }
      style={{ backgroundColor: color }}
    >
      {waves[wave]}
      <div className="wallet-brand">
        <Icon />
        <b>{issuer}</b>
        {issuer !== kind && <span>{kind}</span>}
      </div>
      {back ? null : isBank ? (
        <div className="wallet-chip" />
      ) : light ? (
        <ContactRound className="wallet-person" />
      ) : (
        <Icon className="wallet-person" />
      )}
      {!back && kind !== '居民身份证' && title !== issuer && (
        <span className="wallet-alias">{title}</span>
      )}
      {children ?? (
        <div className="wallet-secrets">
          <div className={numberText.length > 19 ? 'long-number' : undefined}>
            <span className="wallet-value">{numberText}</span>
          </div>
        </div>
      )}
    </div>
  )
}
