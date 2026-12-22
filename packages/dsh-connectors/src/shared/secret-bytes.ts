const BASE64 = new TextEncoder().encode(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
)
const PAD = 0x3d

function base64Bytes(bytes: Uint8Array): Uint8Array {
  const whole = Math.floor(bytes.length / 3)
  const rest = bytes.length - whole * 3
  const out = new Uint8Array(whole * 4 + (rest === 0 ? 0 : 4))
  let at = 0
  for (let i = 0; i < whole * 3; i += 3) {
    const n =
      ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8) | (bytes[i + 2] as number)
    out[at++] = BASE64[(n >> 18) & 63] as number
    out[at++] = BASE64[(n >> 12) & 63] as number
    out[at++] = BASE64[(n >> 6) & 63] as number
    out[at++] = BASE64[n & 63] as number
  }
  if (rest > 0) {
    const a = bytes[whole * 3] as number
    const b = rest === 2 ? (bytes[whole * 3 + 1] as number) : 0
    const n = (a << 16) | (b << 8)
    out[at++] = BASE64[(n >> 18) & 63] as number
    out[at++] = BASE64[(n >> 12) & 63] as number
    out[at++] = rest === 2 ? (BASE64[(n >> 6) & 63] as number) : PAD
    out[at++] = PAD
  }
  return out
}

const INSPECT = Symbol.for("nodejs.util.inspect.custom")
const REDACTED = "[secret]"

export class SecretBytes {
  #bytes: Uint8Array | undefined
  readonly #length: number

  private constructor(bytes: Uint8Array) {
    this.#bytes = bytes
    this.#length = bytes.byteLength
  }

  static from(bytes: Uint8Array): SecretBytes {
    if (!(bytes instanceof Uint8Array)) throw new TypeError("a secret is a Uint8Array")
    const own = new Uint8Array(bytes.byteLength)
    own.set(bytes)
    bytes.fill(0)
    return new SecretBytes(own)
  }

  get length(): number {
    return this.#length
  }

  get spent(): boolean {
    return this.#bytes === undefined
  }

  async use<T>(work: (bytes: Uint8Array) => Promise<T> | T): Promise<T> {
    const bytes = this.#bytes
    if (bytes === undefined) throw new Error("this secret was already used")
    this.#bytes = undefined
    try {
      return await work(bytes)
    } finally {
      bytes.fill(0)
    }
  }

  copy(): SecretBytes {
    const bytes = this.#bytes
    if (bytes === undefined) throw new Error("this secret was already used")
    return SecretBytes.from(bytes.slice())
  }

  base64(): SecretBytes {
    const bytes = this.#bytes
    if (bytes === undefined) throw new Error("this secret was already used")
    return new SecretBytes(base64Bytes(bytes))
  }

  wipe(): void {
    this.#bytes?.fill(0)
    this.#bytes = undefined
  }

  toString(): string {
    return REDACTED
  }

  toJSON(): string {
    return REDACTED
  }

  [INSPECT](): string {
    return REDACTED
  }
}
