import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { hashRaw } from '@node-rs/argon2'
import { z } from 'zod'
import { VaultDataSchema, type VaultData } from '../../shared/contracts'

const ARGON2_DEFAULTS = {
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
  hashLength: 32 as const
}

const KdfParamsSchema = z.object({
  name: z.literal('argon2id'),
  salt: z.string().min(16).max(128),
  memoryCost: z.number().int().min(8192).max(262144),
  timeCost: z.number().int().min(1).max(10),
  parallelism: z.number().int().min(1).max(4),
  hashLength: z.literal(32)
})

export type KdfParams = z.infer<typeof KdfParamsSchema>

const AesGcmPayloadSchema = z.object({
  alg: z.literal('aes-256-gcm'),
  nonce: z.string().min(8).max(64),
  ciphertext: z.string().max(32_000_000),
  tag: z.string().min(8).max(64)
})

const WrappedKeySchema = z.discriminatedUnion('alg', [
  z.object({
    alg: z.literal('aes-256-gcm'),
    nonce: z.string().min(8).max(64),
    ciphertext: z.string().min(8).max(256),
    tag: z.string().min(8).max(64)
  }),
  z.object({
    alg: z.literal('dpapi'),
    data: z.string().min(8).max(8192)
  })
])

const VaultHeaderSchema = z.object({
  format: z.literal('passkeeper-vault'),
  version: z.literal(1),
  keyProtection: z.enum(['password', 'dpapi']),
  kdf: KdfParamsSchema.nullable(),
  wrappedKey: WrappedKeySchema
})

const VaultFileSchema = z.object({
  header: VaultHeaderSchema,
  payload: AesGcmPayloadSchema
})

export type VaultHeader = z.infer<typeof VaultHeaderSchema>
export interface VaultFile {
  header: VaultHeader
  payload: z.infer<typeof AesGcmPayloadSchema>
}

export type VaultCryptoErrorCode =
  | 'WRONG_PASSWORD'
  | 'PASSWORD_REQUIRED'
  | 'DPAPI_FAILED'
  | 'CORRUPT'
  | 'INVALID_INPUT'

export class VaultCryptoError extends Error {
  readonly code: VaultCryptoErrorCode

  constructor(code: VaultCryptoErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'VaultCryptoError'
    this.code = code
  }
}

interface AesGcmParts {
  nonce: string
  ciphertext: string
  tag: string
}

function encryptAesGcm(key: Buffer, plaintext: Buffer, aad: Buffer, nonce?: Buffer): AesGcmParts {
  const iv = nonce ?? randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  cipher.setAAD(aad)
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    nonce: iv.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    tag: tag.toString('base64')
  }
}

function decryptAesGcm(
  key: Buffer,
  blob: { nonce: string; ciphertext: string; tag: string },
  aad: Buffer
): Buffer {
  const iv = Buffer.from(blob.nonce, 'base64')
  const tag = Buffer.from(blob.tag, 'base64')
  const ciphertext = Buffer.from(blob.ciphertext, 'base64')
  if (iv.length !== 12 || tag.length !== 16) throw new VaultCryptoError('CORRUPT')
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  decipher.setAAD(aad)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

function canonicalKdf(kdf: KdfParams): KdfParams {
  return {
    name: 'argon2id',
    salt: kdf.salt,
    memoryCost: kdf.memoryCost,
    timeCost: kdf.timeCost,
    parallelism: kdf.parallelism,
    hashLength: kdf.hashLength
  }
}

function buildAad(header: Pick<VaultHeader, 'keyProtection' | 'kdf' | 'wrappedKey'>): Buffer {
  const kdf = header.keyProtection === 'password' && header.kdf ? canonicalKdf(header.kdf) : null
  const wrapped =
    header.wrappedKey.alg === 'aes-256-gcm'
      ? { alg: 'aes-256-gcm' as const, nonce: header.wrappedKey.nonce }
      : { alg: 'dpapi' as const }
  return Buffer.from(
    JSON.stringify({
      format: 'passkeeper-vault',
      version: 1,
      keyProtection: header.keyProtection,
      kdf,
      wrappedKey: wrapped
    }),
    'utf8'
  )
}

async function deriveKek(password: string, kdf: KdfParams): Promise<Buffer> {
  const salt = Buffer.from(kdf.salt, 'base64')
  if (salt.length < 8) throw new VaultCryptoError('CORRUPT')
  const options = {
    algorithm: 2,
    version: 1,
    memoryCost: kdf.memoryCost,
    timeCost: kdf.timeCost,
    parallelism: kdf.parallelism,
    outputLen: kdf.hashLength,
    salt
  }
  const raw = await hashRaw(Buffer.from(password, 'utf8'), options as never)
  return Buffer.from(raw)
}

export function parseVaultFile(raw: unknown): VaultFile {
  const result = VaultFileSchema.safeParse(raw)
  if (!result.success) throw new VaultCryptoError('CORRUPT')
  const file = result.data as VaultFile
  if (file.header.keyProtection === 'password') {
    if (!file.header.kdf || file.header.wrappedKey.alg !== 'aes-256-gcm') {
      throw new VaultCryptoError('CORRUPT')
    }
  } else if (file.header.kdf !== null || file.header.wrappedKey.alg !== 'dpapi') {
    throw new VaultCryptoError('CORRUPT')
  }
  return file
}

export type VaultProtection =
  | { mode: 'password'; password: string }
  | { mode: 'dpapi'; encryptDpapi: (plain: Buffer) => Buffer | Promise<Buffer> }

export interface CreateVaultOptions {
  kdfParams?: Pick<KdfParams, 'memoryCost' | 'timeCost' | 'parallelism' | 'hashLength'>
}

export async function createVaultFile(
  data: VaultData,
  protection: VaultProtection,
  options: CreateVaultOptions = {}
): Promise<{ file: VaultFile; dek: Buffer }> {
  const parsedData = VaultDataSchema.safeParse(data)
  if (!parsedData.success) throw new VaultCryptoError('INVALID_INPUT')

  const dek = randomBytes(32)
  const payloadPlain = Buffer.from(JSON.stringify(parsedData.data), 'utf8')

  try {
    let header: VaultHeader
    if (protection.mode === 'password') {
      const params = options.kdfParams ?? ARGON2_DEFAULTS
      const kdf: KdfParams = {
        name: 'argon2id',
        salt: randomBytes(16).toString('base64'),
        memoryCost: params.memoryCost,
        timeCost: params.timeCost,
        parallelism: params.parallelism,
        hashLength: params.hashLength
      }
      const kek = await deriveKek(protection.password, kdf)
      try {
        const wrapNonce = randomBytes(12)
        const tempHeader = {
          keyProtection: 'password' as const,
          kdf,
          wrappedKey: {
            alg: 'aes-256-gcm' as const,
            nonce: wrapNonce.toString('base64'),
            ciphertext: '',
            tag: ''
          }
        }
        const wrapAad = buildAad(tempHeader)
        const wrapped = encryptAesGcm(kek, dek, wrapAad, wrapNonce)
        header = {
          format: 'passkeeper-vault',
          version: 1,
          keyProtection: 'password',
          kdf,
          wrappedKey: { alg: 'aes-256-gcm', ...wrapped }
        }
      } finally {
        kek.fill(0)
      }
    } else {
      const wrapper = await protection.encryptDpapi(dek)
      if (!Buffer.isBuffer(wrapper) || wrapper.length === 0) {
        throw new VaultCryptoError('DPAPI_FAILED')
      }
      header = {
        format: 'passkeeper-vault',
        version: 1,
        keyProtection: 'dpapi',
        kdf: null,
        wrappedKey: { alg: 'dpapi', data: wrapper.toString('base64') }
      }
    }

    const aad = buildAad(header)
    const payload = encryptAesGcm(dek, payloadPlain, aad)
    return {
      file: parseVaultFile({ header, payload: { alg: 'aes-256-gcm', ...payload } }),
      dek
    }
  } catch (error) {
    dek.fill(0)
    if (error instanceof VaultCryptoError) throw error
    throw new VaultCryptoError('DPAPI_FAILED')
  } finally {
    payloadPlain.fill(0)
  }
}

export function sealWithExistingKey(data: VaultData, header: VaultHeader, dek: Buffer): VaultFile {
  const parsedData = VaultDataSchema.safeParse(data)
  if (!parsedData.success) throw new VaultCryptoError('INVALID_INPUT')
  if (!Buffer.isBuffer(dek) || dek.length !== 32) throw new VaultCryptoError('CORRUPT')
  const payloadPlain = Buffer.from(JSON.stringify(parsedData.data), 'utf8')
  try {
    const aad = buildAad(header)
    const payload = encryptAesGcm(dek, payloadPlain, aad)
    return parseVaultFile({ header, payload: { alg: 'aes-256-gcm', ...payload } })
  } finally {
    payloadPlain.fill(0)
  }
}

export interface OpenVaultOptions {
  password?: string
  decryptDpapi?: (cipher: Buffer) => Buffer | Promise<Buffer>
}

export async function openVaultFile(
  file: VaultFile,
  options: OpenVaultOptions
): Promise<{ data: VaultData; dek: Buffer }> {
  const { header } = file
  const aad = buildAad(header)
  let dek: Buffer

  if (header.keyProtection === 'password') {
    if (!options.password) throw new VaultCryptoError('PASSWORD_REQUIRED')
    if (!header.kdf || header.wrappedKey.alg !== 'aes-256-gcm') {
      throw new VaultCryptoError('CORRUPT')
    }
    const kek = await deriveKek(options.password, header.kdf)
    try {
      dek = decryptAesGcm(kek, header.wrappedKey, aad)
    } catch {
      throw new VaultCryptoError('WRONG_PASSWORD')
    } finally {
      kek.fill(0)
    }
    if (dek.length !== 32) {
      dek.fill(0)
      throw new VaultCryptoError('CORRUPT')
    }
  } else {
    if (header.wrappedKey.alg !== 'dpapi' || !options.decryptDpapi) {
      throw new VaultCryptoError('DPAPI_FAILED')
    }
    try {
      dek = await options.decryptDpapi(Buffer.from(header.wrappedKey.data, 'base64'))
    } catch {
      throw new VaultCryptoError('DPAPI_FAILED')
    }
    if (!Buffer.isBuffer(dek) || dek.length !== 32) {
      if (Buffer.isBuffer(dek)) dek.fill(0)
      throw new VaultCryptoError('DPAPI_FAILED')
    }
  }

  try {
    const plain = decryptAesGcm(dek, file.payload, aad)
    try {
      const parsed = VaultDataSchema.safeParse(JSON.parse(plain.toString('utf8')))
      if (!parsed.success) throw new VaultCryptoError('CORRUPT')
      return { data: parsed.data, dek }
    } finally {
      plain.fill(0)
    }
  } catch (error) {
    dek.fill(0)
    if (error instanceof VaultCryptoError) throw error
    throw new VaultCryptoError('CORRUPT')
  }
}

export async function verifyHeaderPassword(
  header: VaultHeader,
  password: string
): Promise<boolean> {
  if (
    header.keyProtection !== 'password' ||
    !header.kdf ||
    header.wrappedKey.alg !== 'aes-256-gcm'
  ) {
    return false
  }
  const kek = await deriveKek(password, header.kdf)
  try {
    const dek = decryptAesGcm(kek, header.wrappedKey, buildAad(header))
    const ok = dek.length === 32
    dek.fill(0)
    return ok
  } catch {
    return false
  } finally {
    kek.fill(0)
  }
}
