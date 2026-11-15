/**
 * Proteside SDK API client (server side only: the storefront never calls these endpoints) and the
 * entitlement decision table.
 *
 * Only HTTP 200 and 401 change the decision. 429, 5xx, timeouts and network errors keep the previous
 * state; the last active/grace answer is honoured for up to 48 hours after the last success, then the
 * plugin fails closed. A store that was never validated never loads the protection.
 */
import { PLATFORM, PLUGIN_VERSION, REQUEST_TIMEOUT_MS, SDK_API_URL, SDK_KEY_RE, TOLERANCE_MS, type ReleaseChannel } from './constants'

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export function userAgent(site: string): string {
  return `Proteside-Medusa/${PLUGIN_VERSION}; ${site}`
}

export type RemoteStatus = 'active' | 'grace' | 'suspended' | 'inactive'

export interface StatusBody {
  active: boolean
  status: RemoteStatus
  plan: string | null
  graceUntil: string | null
  cdnBase: string | null
  domainMismatch: boolean
}

export type StatusResult =
  | { kind: 'ok'; httpCode: 200; body: StatusBody }
  | { kind: 'invalid'; httpCode: 401 }
  | { kind: 'transient'; httpCode: number | null; message: string }

export interface ClientOptions {
  fetchImpl?: FetchLike
  timeoutMs?: number
  apiBase?: string
}

async function timedFetch(fetchImpl: FetchLike, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.name === 'AbortError' ? 'timeout' : err.message
  return String(err)
}

function normalizeStatus(body: Record<string, unknown>): StatusBody {
  const raw = String(body.status ?? '')
  const status: RemoteStatus =
    raw === 'active' || raw === 'grace' || raw === 'suspended' || raw === 'inactive' ? raw : body.active === true ? 'active' : 'inactive'
  return {
    active: body.active === true,
    status,
    plan: typeof body.plan === 'string' ? body.plan : null,
    graceUntil: typeof body.graceUntil === 'string' ? body.graceUntil : null,
    cdnBase: typeof body.cdnBase === 'string' ? body.cdnBase : null,
    domainMismatch: body.domainMismatch === true,
  }
}

/** GET /api/sdk/status?key=…&site=…&platform=medusa&version=… */
export async function fetchStatus(params: { key: string; site: string }, opts: ClientOptions = {}): Promise<StatusResult> {
  if (!SDK_KEY_RE.test(params.key)) return { kind: 'invalid', httpCode: 401 }
  const fetchImpl = opts.fetchImpl ?? (globalThis.fetch as FetchLike)
  const base = (opts.apiBase ?? SDK_API_URL).replace(/\/+$/, '')
  const qs = new URLSearchParams({ key: params.key, site: params.site, platform: PLATFORM, version: PLUGIN_VERSION })
  try {
    const res = await timedFetch(
      fetchImpl,
      `${base}/status?${qs.toString()}`,
      { method: 'GET', headers: { Accept: 'application/json', 'User-Agent': userAgent(params.site), 'Cache-Control': 'no-store' } },
      opts.timeoutMs ?? REQUEST_TIMEOUT_MS,
    )
    if (res.status === 200) {
      let json: unknown
      try {
        json = await res.json()
      } catch {
        return { kind: 'transient', httpCode: 200, message: 'malformed JSON from status endpoint' }
      }
      if (!json || typeof json !== 'object') return { kind: 'transient', httpCode: 200, message: 'unexpected status payload' }
      return { kind: 'ok', httpCode: 200, body: normalizeStatus(json as Record<string, unknown>) }
    }
    if (res.status === 401) return { kind: 'invalid', httpCode: 401 }
    return { kind: 'transient', httpCode: res.status, message: `HTTP ${res.status}` }
  } catch (err) {
    return { kind: 'transient', httpCode: null, message: errorMessage(err) }
  }
}

export interface ConfigBody {
  rules: unknown[]
  gtmContainers: unknown[]
  channel: ReleaseChannel | null
}

export type ConfigResult = { kind: 'ok'; body: ConfigBody } | { kind: 'error'; httpCode: number | null; message: string }

/** GET /api/sdk/config?key=… (active rules, allowed GTM containers, release channel). */
export async function fetchConfig(params: { key: string; site: string }, opts: ClientOptions = {}): Promise<ConfigResult> {
  if (!SDK_KEY_RE.test(params.key)) return { kind: 'error', httpCode: null, message: 'invalid key format' }
  const fetchImpl = opts.fetchImpl ?? (globalThis.fetch as FetchLike)
  const base = (opts.apiBase ?? SDK_API_URL).replace(/\/+$/, '')
  try {
    const res = await timedFetch(
      fetchImpl,
      `${base}/config?${new URLSearchParams({ key: params.key }).toString()}`,
      { method: 'GET', headers: { Accept: 'application/json', 'User-Agent': userAgent(params.site) } },
      opts.timeoutMs ?? REQUEST_TIMEOUT_MS,
    )
    if (res.status !== 200) return { kind: 'error', httpCode: res.status, message: `HTTP ${res.status}` }
    const json = (await res.json()) as Record<string, unknown>
    if (!json || typeof json !== 'object') return { kind: 'error', httpCode: 200, message: 'unexpected config payload' }
    return {
      kind: 'ok',
      body: {
        rules: Array.isArray(json.rules) ? json.rules : [],
        gtmContainers: Array.isArray(json.gtmContainers) ? json.gtmContainers : [],
        channel: json.channel === 'latest' ? 'latest' : json.channel === 'stable' ? 'stable' : null,
      },
    }
  } catch (err) {
    return { kind: 'error', httpCode: null, message: errorMessage(err) }
  }
}

export type KnownStatus = RemoteStatus | 'invalid' | 'unknown'

/** Persisted state (JSON column of the settings row). Timestamps are epoch milliseconds. */
export interface EntitlementState {
  /** Last definitive answer; 'unknown' = never validated. */
  status: KnownStatus
  plan: string | null
  graceUntil: string | null
  cdnBase: string | null
  domainMismatch: boolean
  checkedAt: number | null
  lastSuccessAt: number | null
  httpCode: number | null
  message: string | null
  connectionError: boolean
  /** From /api/sdk/config. */
  channel: ReleaseChannel | null
  inlineRules: unknown[]
  inlineGtm: unknown[]
  configCheckedAt: number | null
}

export const EMPTY_STATE: EntitlementState = {
  status: 'unknown',
  plan: null,
  graceUntil: null,
  cdnBase: null,
  domainMismatch: false,
  checkedAt: null,
  lastSuccessAt: null,
  httpCode: null,
  message: null,
  connectionError: false,
  channel: null,
  inlineRules: [],
  inlineGtm: [],
  configCheckedAt: null,
}

/** Reads a stored JSON value back into a complete state (unknown fields are dropped). */
export function normalizeState(raw: unknown): EntitlementState {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STATE }
  const r = raw as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const status = r.status
  return {
    status:
      status === 'active' || status === 'grace' || status === 'suspended' || status === 'inactive' || status === 'invalid'
        ? status
        : 'unknown',
    plan: str(r.plan),
    graceUntil: str(r.graceUntil),
    cdnBase: str(r.cdnBase),
    domainMismatch: r.domainMismatch === true,
    checkedAt: num(r.checkedAt),
    lastSuccessAt: num(r.lastSuccessAt),
    httpCode: num(r.httpCode),
    message: str(r.message),
    connectionError: r.connectionError === true,
    channel: r.channel === 'latest' ? 'latest' : r.channel === 'stable' ? 'stable' : null,
    inlineRules: Array.isArray(r.inlineRules) ? r.inlineRules : [],
    inlineGtm: Array.isArray(r.inlineGtm) ? r.inlineGtm : [],
    configCheckedAt: num(r.configCheckedAt),
  }
}

/** Folds a status result into the state. Only 200 and 401 change the decision. */
export function applyStatus(prev: EntitlementState, result: StatusResult, now: number): EntitlementState {
  if (result.kind === 'ok') {
    const b = result.body
    return {
      ...prev,
      status: b.status,
      plan: b.plan,
      graceUntil: b.graceUntil,
      cdnBase: b.cdnBase ?? prev.cdnBase,
      domainMismatch: b.domainMismatch,
      checkedAt: now,
      lastSuccessAt: now,
      httpCode: 200,
      message: null,
      connectionError: false,
    }
  }
  if (result.kind === 'invalid') {
    return {
      ...prev,
      status: 'invalid',
      plan: null,
      graceUntil: null,
      domainMismatch: false,
      checkedAt: now,
      lastSuccessAt: now,
      httpCode: 401,
      message: null,
      connectionError: false,
    }
  }
  return { ...prev, checkedAt: now, httpCode: result.httpCode, message: result.message, connectionError: true }
}

/** Folds a config result into the state. A failed fetch keeps the previous rules and channel. */
export function applyConfig(prev: EntitlementState, result: ConfigResult, now: number): EntitlementState {
  if (result.kind !== 'ok') return prev
  return {
    ...prev,
    channel: result.body.channel ?? prev.channel,
    inlineRules: result.body.rules,
    inlineGtm: result.body.gtmContainers,
    configCheckedAt: now,
  }
}

/**
 * Decision table:
 *   active/grace + API ok                        → load
 *   suspended/inactive/invalid                   → no
 *   never validated                              → no (fail-closed)
 *   active/grace + unreachable, success ≤ 48 h   → load (tolerance)
 *   active/grace + unreachable, success > 48 h   → no
 */
export function shouldInject(state: EntitlementState, now: number): boolean {
  if (state.status !== 'active' && state.status !== 'grace') return false
  if (state.lastSuccessAt === null) return false
  if (!state.connectionError) return true
  return now - state.lastSuccessAt <= TOLERANCE_MS
}

/** True when the last check is older than the configured interval (or there was none). */
export function isDue(state: EntitlementState, hours: number, now: number): boolean {
  if (state.checkedAt === null) return true
  return now - state.checkedAt >= hours * 60 * 60 * 1000
}
