export interface ParsedErrorShape {
  error?: {
    code?: string
    message?: string
  }
  detail?: string
}

export class InvalidApiResponseError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function parseApiJsonBody<T>(
  rawText: string,
  status: number,
  ok: boolean,
  contentType: string | null
): T {
  let parsed: unknown = null
  try {
    parsed = rawText ? JSON.parse(rawText) : null
  } catch {
    if (!ok) {
      throw new InvalidApiResponseError(status, `HTTP_${status}`, `Request failed (${status})`)
    }
    throw new InvalidApiResponseError(
      status,
      'INVALID_API_RESPONSE',
      'Expected JSON from backend API, received non-JSON payload (verify VITE_API_BASE_URL).'
    )
  }

  if (!ok) {
    const errObj =
      typeof parsed === 'object' && parsed !== null ? (parsed as ParsedErrorShape) : {}
    const code = errObj.error?.code ?? `HTTP_${status}`
    const msg = errObj.error?.message ?? errObj.detail ?? `Request failed (${status})`
    throw new InvalidApiResponseError(status, code, msg)
  }

  if (
    parsed === null ||
    (contentType && !contentType.toLowerCase().includes('json') && typeof parsed !== 'object')
  ) {
    throw new InvalidApiResponseError(
      status,
      'INVALID_API_RESPONSE',
      'Backend returned an empty or unexpected non-JSON response.'
    )
  }

  return parsed as T
}

export function ensureApiArray<T>(value: unknown, endpointLabel: string): T[] {
  if (!Array.isArray(value)) {
    throw new InvalidApiResponseError(
      200,
      'INVALID_API_RESPONSE',
      `Expected array response from ${endpointLabel}, received ${typeof value}.`
    )
  }
  return value as T[]
}

export function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : []
}
