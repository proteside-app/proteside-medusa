import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { PLUGIN_VERSION, TOLERANCE_MS } from '../src/lib/constants'
import {
  applyConfig,
  applyStatus,
  EMPTY_STATE,
  fetchConfig,
  fetchStatus,
  isDue,
  normalizeState,
  shouldInject,
  type FetchLike,
  type StatusResult,
} from '../src/lib/entitlement'

const KEY = 'pk_live_3f9c1a7b2e4d6f8a0c1e3b5d7f9a1c3e'
const T0 = 1_800_000_000_000
const H = 60 * 60 * 1000
const ok = (status: 'active' | 'grace' | 'suspended' | 'inactive', extra: Record<string, unknown> = {}): StatusResult => ({
  kind: 'ok',
  httpCode: 200,
  body: { active: status === 'active' || status === 'grace', status, plan: 'essential', graceUntil: null, cdnBase: null, domainMismatch: false, ...extra },
})
const transient: StatusResult = { kind: 'transient', httpCode: 503, message: 'HTTP 503' }

describe('entitlement decision table', () => {
  it('active / grace with API ok → load', () => {
    assert.equal(shouldInject(applyStatus(EMPTY_STATE, ok('active'), T0), T0), true)
    assert.equal(shouldInject(applyStatus(EMPTY_STATE, ok('grace'), T0), T0), true)
  })

  it('suspended / inactive / invalid → no', () => {
    assert.equal(shouldInject(applyStatus(EMPTY_STATE, ok('suspended'), T0), T0), false)
    assert.equal(shouldInject(applyStatus(EMPTY_STATE, ok('inactive'), T0), T0), false)
    assert.equal(shouldInject(applyStatus(EMPTY_STATE, { kind: 'invalid', httpCode: 401 }, T0), T0), false)
  })

  it('never validated + unavailable → no (fail-closed)', () => {
    const s = applyStatus(EMPTY_STATE, transient, T0)
    assert.equal(s.status, 'unknown')
    assert.equal(s.connectionError, true)
    assert.equal(shouldInject(s, T0), false)
  })

  it('active + unavailable: tolerated for 48 h after the last success, then fails closed', () => {
    const active = applyStatus(EMPTY_STATE, ok('active'), T0)
    const down = applyStatus(active, transient, T0 + 47 * H)
    assert.equal(down.status, 'active')
    assert.equal(down.lastSuccessAt, T0)
    assert.equal(shouldInject(down, T0 + TOLERANCE_MS), true)
    assert.equal(shouldInject(down, T0 + TOLERANCE_MS + 1), false)
    const back = applyStatus(down, ok('active'), T0 + 50 * H)
    assert.equal(back.connectionError, false)
    assert.equal(shouldInject(back, T0 + 50 * H), true)
  })

  it('429 keeps a suspended store suspended (only 200/401 change the decision)', () => {
    const s = applyStatus(applyStatus(EMPTY_STATE, ok('suspended'), T0), { kind: 'transient', httpCode: 429, message: 'HTTP 429' }, T0 + H)
    assert.equal(s.status, 'suspended')
    assert.equal(shouldInject(s, T0 + H), false)
  })

  it('domainMismatch is advisory only', () => {
    assert.equal(shouldInject(applyStatus(EMPTY_STATE, ok('active', { domainMismatch: true }), T0), T0), true)
  })

  it('config keeps previous rules and channel on failure', () => {
    const s1 = applyConfig(EMPTY_STATE, { kind: 'ok', body: { rules: [{ a: 1 }], gtmContainers: ['GTM-AAAA'], channel: 'latest' } }, T0)
    const s2 = applyConfig(s1, { kind: 'error', httpCode: 503, message: 'HTTP 503' }, T0 + H)
    assert.deepEqual(s2.inlineRules, [{ a: 1 }])
    assert.equal(s2.channel, 'latest')
    assert.equal(s2.configCheckedAt, T0)
  })

  it('isDue follows the interval', () => {
    assert.equal(isDue(EMPTY_STATE, 12, T0), true)
    const s = applyStatus(EMPTY_STATE, ok('active'), T0)
    assert.equal(isDue(s, 12, T0 + 11 * H), false)
    assert.equal(isDue(s, 12, T0 + 12 * H), true)
  })

  it('normalizeState drops garbage', () => {
    assert.deepEqual(normalizeState(null), EMPTY_STATE)
    const s = normalizeState({ status: 'hacked', checkedAt: 'x', inlineRules: 'no', channel: 'beta' })
    assert.equal(s.status, 'unknown')
    assert.equal(s.checkedAt, null)
    assert.deepEqual(s.inlineRules, [])
    assert.equal(s.channel, null)
  })
})

function mockFetch(status: number, body: unknown, seen: Array<{ url: string; init?: RequestInit }> = []): FetchLike {
  return async (url, init) => {
    seen.push({ url, init })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }
}

describe('API client', () => {
  it('status: query, User-Agent and no-store', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = []
    const r = await fetchStatus(
      { key: KEY, site: 'https://shop.example.com' },
      { fetchImpl: mockFetch(200, { active: true, status: 'active', plan: 'essential', graceUntil: null, cdnBase: 'https://cdn.proteside.com/v1', domainMismatch: false }, seen) },
    )
    assert.equal(r.kind, 'ok')
    const u = new URL(seen[0].url)
    assert.equal(u.origin + u.pathname, 'https://app.proteside.com/api/sdk/status')
    assert.equal(u.searchParams.get('key'), KEY)
    assert.equal(u.searchParams.get('site'), 'https://shop.example.com')
    assert.equal(u.searchParams.get('platform'), 'medusa')
    assert.equal(u.searchParams.get('version'), PLUGIN_VERSION)
    const h = seen[0].init?.headers as Record<string, string>
    assert.equal(h['User-Agent'], `Proteside-Medusa/${PLUGIN_VERSION}; https://shop.example.com`)
    assert.equal(h['Cache-Control'], 'no-store')
  })

  it('status: 401 → invalid; 429/500/bad JSON/network → transient', async () => {
    assert.equal((await fetchStatus({ key: KEY, site: 's' }, { fetchImpl: mockFetch(401, { active: false, status: 'invalid' }) })).kind, 'invalid')
    assert.equal((await fetchStatus({ key: KEY, site: 's' }, { fetchImpl: mockFetch(429, {}) })).kind, 'transient')
    assert.equal((await fetchStatus({ key: KEY, site: 's' }, { fetchImpl: mockFetch(500, {}) })).kind, 'transient')
    assert.equal((await fetchStatus({ key: KEY, site: 's' }, { fetchImpl: mockFetch(200, 'not json') })).kind, 'transient')
    const net = await fetchStatus({ key: KEY, site: 's' }, { fetchImpl: async () => { throw new Error('ECONNREFUSED') } })
    assert.deepEqual(net, { kind: 'transient', httpCode: null, message: 'ECONNREFUSED' })
  })

  it('status: times out after the configured delay', async () => {
    const slow: FetchLike = (_u, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      })
    const r = await fetchStatus({ key: KEY, site: 's' }, { fetchImpl: slow, timeoutMs: 20 })
    assert.deepEqual(r, { kind: 'transient', httpCode: null, message: 'timeout' })
  })

  it('status: a malformed key never leaves the server', async () => {
    let called = false
    const r = await fetchStatus({ key: 'pk_live_nope', site: 's' }, { fetchImpl: async () => { called = true; return new Response('{}') } })
    assert.equal(r.kind, 'invalid')
    assert.equal(called, false)
  })

  it('config: rules, GTM and channel', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = []
    const r = await fetchConfig(
      { key: KEY, site: 's' },
      { fetchImpl: mockFetch(200, { v: 2, rules: [{ type: 'block', target: 'domain', value: 'x.io' }], gtmContainers: ['GTM-AAAA'], channel: 'latest' }, seen) },
    )
    assert.deepEqual(r, { kind: 'ok', body: { rules: [{ type: 'block', target: 'domain', value: 'x.io' }], gtmContainers: ['GTM-AAAA'], channel: 'latest' } })
    assert.equal(seen[0].url, `https://app.proteside.com/api/sdk/config?key=${KEY}`)
  })
})
