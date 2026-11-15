import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { applyConfig, applyStatus, EMPTY_STATE, type EntitlementState } from '../src/lib/entitlement'
import {
  DEFAULT_SETTINGS,
  decision,
  diagnostics,
  effectiveChannel,
  normalizeSettings,
  storefrontPayload,
  validateUpdate,
  type SettingsValues,
} from '../src/lib/settings'

const KEY = 'pk_live_3f9c1a7b2e4d6f8a0c1e3b5d7f9a1c3e'
const T0 = 1_800_000_000_000
const withKey: SettingsValues = { ...DEFAULT_SETTINGS, sdk_key: KEY }
const active: EntitlementState = applyStatus(
  EMPTY_STATE,
  { kind: 'ok', httpCode: 200, body: { active: true, status: 'active', plan: 'essential', graceUntil: null, cdnBase: null, domainMismatch: false } },
  T0,
)

describe('settings validation', () => {
  it('accepts a full valid update', () => {
    const r = validateUpdate(
      {
        sdk_key: ` ${KEY} `,
        site_url: 'https://shop.example.com/some/path?x=1',
        pages: { cart: true },
        custom_patterns: '/promo/*',
        channel: 'latest',
        calibration: '45',
        revalidate_hours: '6',
        embed_rules: false,
      },
      DEFAULT_SETTINGS,
    )
    assert.ok(r.ok)
    if (!r.ok) return
    assert.equal(r.values.sdk_key, KEY)
    assert.equal(r.values.site_url, 'https://shop.example.com')
    assert.equal(r.values.pages.cart, true)
    assert.equal(r.values.pages.checkout, true, 'pages not sent keep their value')
    assert.equal(r.values.calibration, 45)
    assert.equal(r.values.revalidate_hours, 6)
    assert.equal(r.keyChanged, true)
  })

  it('reports each invalid field and unexpected fields', () => {
    const r = validateUpdate(
      { sdk_key: 'sk_live_x', site_url: 'ftp://x', channel: 'beta', calibration: 5, revalidate_hours: 3, embed_rules: 'yes', pages: [], badge: true },
      DEFAULT_SETTINGS,
    )
    assert.equal(r.ok, false)
    if (r.ok) return
    assert.deepEqual(
      r.errors.map((e) => `${e.field}:${e.code}`).sort(),
      [
        'badge:unexpected_field',
        'calibration:invalid_calibration',
        'channel:invalid_channel',
        'embed_rules:invalid_boolean',
        'pages:invalid_pages',
        'revalidate_hours:invalid_interval',
        'sdk_key:invalid_sdk_key',
        'site_url:invalid_url',
      ],
    )
  })

  it('a key with a trailing newline is trimmed, an empty key disconnects', () => {
    const a = validateUpdate({ sdk_key: KEY + '\n' }, DEFAULT_SETTINGS)
    assert.ok(a.ok && a.values.sdk_key === KEY)
    const b = validateUpdate({ sdk_key: '' }, withKey)
    assert.ok(b.ok && b.values.sdk_key === null && b.keyChanged)
  })

  it('rejects credentials in the storefront URL and non-object bodies', () => {
    assert.equal(validateUpdate({ site_url: 'https://u:p@shop.example.com' }, DEFAULT_SETTINGS).ok, false)
    assert.equal(validateUpdate(null, DEFAULT_SETTINGS).ok, false)
    assert.equal(validateUpdate([], DEFAULT_SETTINGS).ok, false)
  })

  it('normalizeSettings repairs a stored row', () => {
    const s = normalizeSettings({ sdk_key: 'bad', channel: 'x', revalidate_hours: 7, embed_rules: null, pages: { cart: true } })
    assert.equal(s.sdk_key, null)
    assert.equal(s.channel, 'dashboard')
    assert.equal(s.revalidate_hours, 12)
    assert.equal(s.embed_rules, true)
    assert.equal(s.pages.cart, true)
  })
})

describe('decision and storefront payload', () => {
  it('reasons for not loading', () => {
    assert.deepEqual(decision(DEFAULT_SETTINGS, active, T0), { enabled: false, reason: 'no_key' })
    assert.deepEqual(decision(withKey, EMPTY_STATE, T0), { enabled: false, reason: 'not_verified' })
    const suspended = applyStatus(EMPTY_STATE, { kind: 'ok', httpCode: 200, body: { active: false, status: 'suspended', plan: null, graceUntil: null, cdnBase: null, domainMismatch: false } }, T0)
    assert.deepEqual(decision(withKey, suspended, T0), { enabled: false, reason: 'not_entitled' })
    const lost = applyStatus(active, { kind: 'transient', httpCode: null, message: 'timeout' }, T0 + 1)
    assert.deepEqual(decision(withKey, lost, T0 + 49 * 3_600_000), { enabled: false, reason: 'connection_lost' })
    const noPages = { ...withKey, pages: { ...withKey.pages, checkout: false, order_confirmation: false } }
    assert.deepEqual(decision(noPages, active, T0), { enabled: false, reason: 'no_pages' })
    assert.deepEqual(decision(withKey, active, T0), { enabled: true })
  })

  it('enabled payload carries the script and its hash; disabled carries only the reason', () => {
    const on = storefrontPayload(withKey, active, T0, '1.0.0')
    assert.equal(on.enabled, true)
    if (!on.enabled) return
    assert.ok(on.script.js.startsWith('"use strict";'))
    assert.equal(on.script.id, 'proteside-bootstrapper')
    assert.ok(on.script.sha256.startsWith('sha256-'))
    assert.ok(on.html.startsWith('<!-- Proteside Start --><script id="proteside-bootstrapper"'))
    const off = storefrontPayload(DEFAULT_SETTINGS, active, T0, '1.0.0')
    assert.deepEqual(off, { enabled: false, version: '1.0.0', bootstrapperVersion: '1.1.3', reason: 'no_key' })
    assert.ok(!('script' in off))
  })

  it('inline rules are embedded only when the option is on', () => {
    const st = applyConfig(active, { kind: 'ok', body: { rules: [{ type: 'block', target: 'domain', value: 'evil.example' }], gtmContainers: [], channel: null } }, T0)
    const on = storefrontPayload(withKey, st, T0, '1.0.0')
    const off = storefrontPayload({ ...withKey, embed_rules: false }, st, T0, '1.0.0')
    assert.ok(on.enabled && on.script.js.startsWith('"use strict";window.__PROTE_INLINE__={'))
    assert.ok(off.enabled && !off.script.js.includes('__PROTE_INLINE__={'))
  })

  it('channel: manual override, else dashboard, else stable', () => {
    const latest = applyConfig(active, { kind: 'ok', body: { rules: [], gtmContainers: [], channel: 'latest' } }, T0)
    assert.equal(effectiveChannel(withKey, active), 'stable')
    assert.equal(effectiveChannel(withKey, latest), 'latest')
    assert.equal(effectiveChannel({ ...withKey, channel: 'stable' }, latest), 'stable')
    const d = diagnostics(withKey, latest, T0, 'https://shop.example.com')
    assert.equal(d.shieldUrl, 'https://cdn.proteside.com/v1/latest/shield.js')
    assert.equal(d.channelSource, 'dashboard')
    assert.equal(d.nextCheckAt, T0 + 12 * 3_600_000)
  })
})
