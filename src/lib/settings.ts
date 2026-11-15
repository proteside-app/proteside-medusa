/**
 * Settings validation and the views built from a settings row (storefront payload, admin diagnostics).
 * Pure functions: no Medusa imports, so they run under the plain Node test runner.
 */
import {
  CDN_BASE,
  DEFAULT_REVALIDATE_HOURS,
  REVALIDATE_HOURS,
  SDK_KEY_RE,
  type ChannelSetting,
  type ReleaseChannel,
  type RevalidateHours,
} from './constants'
import { shouldInject, type EntitlementState } from './entitlement'
import { DEFAULT_PAGES, normalizePages, parseCustomPatterns, patternSources, type PageSettings } from './pages'
import { composeSnippet, filterInline, normalizeCalibration, shieldUrl, type ComposedSnippet } from './snippet'
import { BOOTSTRAPPER_VERSION } from './bootstrapper'

export interface SettingsValues {
  sdk_key: string | null
  site_url: string | null
  pages: PageSettings
  custom_patterns: string
  channel: ChannelSetting
  calibration: number | null
  revalidate_hours: RevalidateHours
  embed_rules: boolean
}

export const DEFAULT_SETTINGS: SettingsValues = {
  sdk_key: null,
  site_url: null,
  pages: { ...DEFAULT_PAGES },
  custom_patterns: '',
  channel: 'dashboard',
  calibration: null,
  revalidate_hours: DEFAULT_REVALIDATE_HOURS,
  embed_rules: true,
}

export type ValidationError = { field: keyof SettingsValues; code: string }

export const MAX_CUSTOM_PATTERNS_TEXT = 5_000

/** Origin of an http(s) URL (path, query and fragment dropped), or null. */
export function normalizeSiteUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  try {
    const u = new URL(value.trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (u.username || u.password) return null
    return u.origin
  } catch {
    return null
  }
}

/** Reads a stored row (any shape) into complete settings. */
export function normalizeSettings(row: Partial<Record<keyof SettingsValues, unknown>> | null | undefined): SettingsValues {
  if (!row) return { ...DEFAULT_SETTINGS, pages: { ...DEFAULT_PAGES } }
  const key = typeof row.sdk_key === 'string' && SDK_KEY_RE.test(row.sdk_key) ? row.sdk_key : null
  const channel = row.channel === 'stable' || row.channel === 'latest' ? row.channel : 'dashboard'
  const hours = REVALIDATE_HOURS.includes(row.revalidate_hours as RevalidateHours)
    ? (row.revalidate_hours as RevalidateHours)
    : DEFAULT_REVALIDATE_HOURS
  return {
    sdk_key: key,
    site_url: normalizeSiteUrl(row.site_url),
    pages: normalizePages(row.pages),
    custom_patterns: typeof row.custom_patterns === 'string' ? row.custom_patterns : '',
    channel,
    calibration: normalizeCalibration(row.calibration),
    revalidate_hours: hours,
    embed_rules: row.embed_rules !== false,
  }
}

/**
 * Validates an admin update. Only the fields present are changed. An empty SDK key is allowed and
 * means "disconnect" (the storefront stops loading the protection).
 */
export function validateUpdate(
  input: unknown,
  current: SettingsValues,
): { ok: true; values: SettingsValues; keyChanged: boolean } | { ok: false; errors: ValidationError[] } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: [{ field: 'sdk_key', code: 'invalid_body' }] }
  }
  const body = input as Record<string, unknown>
  const allowed = new Set<string>(Object.keys(DEFAULT_SETTINGS))
  const errors: ValidationError[] = []
  for (const k of Object.keys(body)) {
    if (!allowed.has(k)) errors.push({ field: k as keyof SettingsValues, code: 'unexpected_field' })
  }
  const next: SettingsValues = { ...current, pages: { ...current.pages } }

  if ('sdk_key' in body) {
    const v = body.sdk_key
    if (v === null || (typeof v === 'string' && v.trim() === '')) next.sdk_key = null
    else if (typeof v === 'string' && SDK_KEY_RE.test(v.trim())) next.sdk_key = v.trim()
    else errors.push({ field: 'sdk_key', code: 'invalid_sdk_key' })
  }
  if ('site_url' in body) {
    const v = body.site_url
    if (v === null || (typeof v === 'string' && v.trim() === '')) next.site_url = null
    else {
      const u = normalizeSiteUrl(v)
      if (u) next.site_url = u
      else errors.push({ field: 'site_url', code: 'invalid_url' })
    }
  }
  if ('pages' in body) {
    const v = body.pages
    if (!v || typeof v !== 'object' || Array.isArray(v)) errors.push({ field: 'pages', code: 'invalid_pages' })
    else next.pages = normalizePages({ ...current.pages, ...(v as object) })
  }
  if ('custom_patterns' in body) {
    const v = body.custom_patterns
    if (v === null) next.custom_patterns = ''
    else if (typeof v === 'string' && v.length <= MAX_CUSTOM_PATTERNS_TEXT) next.custom_patterns = v
    else errors.push({ field: 'custom_patterns', code: 'invalid_patterns' })
  }
  if ('channel' in body) {
    const v = body.channel
    if (v === 'dashboard' || v === 'stable' || v === 'latest') next.channel = v
    else errors.push({ field: 'channel', code: 'invalid_channel' })
  }
  if ('calibration' in body) {
    const v = body.calibration
    if (v === null || v === '') next.calibration = null
    else {
      const c = normalizeCalibration(v)
      if (c === null) errors.push({ field: 'calibration', code: 'invalid_calibration' })
      else next.calibration = c
    }
  }
  if ('revalidate_hours' in body) {
    const v = Number(body.revalidate_hours)
    if (REVALIDATE_HOURS.includes(v as RevalidateHours)) next.revalidate_hours = v as RevalidateHours
    else errors.push({ field: 'revalidate_hours', code: 'invalid_interval' })
  }
  if ('embed_rules' in body) {
    if (typeof body.embed_rules === 'boolean') next.embed_rules = body.embed_rules
    else errors.push({ field: 'embed_rules', code: 'invalid_boolean' })
  }
  if (errors.length) return { ok: false, errors }
  return { ok: true, values: next, keyChanged: next.sdk_key !== current.sdk_key }
}

/** Channel the shield.js URL uses: the manual override, else the dashboard's, else stable. */
export function effectiveChannel(settings: SettingsValues, state: EntitlementState): ReleaseChannel {
  if (settings.channel === 'stable' || settings.channel === 'latest') return settings.channel
  return state.channel ?? 'stable'
}

export type DisabledReason = 'no_key' | 'not_verified' | 'not_entitled' | 'connection_lost' | 'no_pages'

export function decision(
  settings: SettingsValues,
  state: EntitlementState,
  now: number,
): { enabled: true } | { enabled: false; reason: DisabledReason } {
  if (!settings.sdk_key) return { enabled: false, reason: 'no_key' }
  if (state.status === 'unknown') return { enabled: false, reason: 'not_verified' }
  if (!shouldInject(state, now)) {
    return { enabled: false, reason: state.status === 'active' || state.status === 'grace' ? 'connection_lost' : 'not_entitled' }
  }
  if (patternSources(settings.pages, parseCustomPatterns(settings.custom_patterns)).length === 0) {
    return { enabled: false, reason: 'no_pages' }
  }
  return { enabled: true }
}

export function buildSnippet(settings: SettingsValues, state: EntitlementState): ComposedSnippet | null {
  if (!settings.sdk_key) return null
  const patterns = patternSources(settings.pages, parseCustomPatterns(settings.custom_patterns))
  if (patterns.length === 0) return null
  return composeSnippet({
    key: settings.sdk_key,
    channel: effectiveChannel(settings, state),
    cdnBase: state.cdnBase,
    calibration: settings.calibration,
    patterns,
    inline: settings.embed_rules ? filterInline(state.inlineRules, state.inlineGtm) : null,
  })
}

/** Body of GET /store/proteside/snippet. */
export type StorefrontPayload =
  | {
      enabled: true
      version: string
      bootstrapperVersion: string
      script: { id: string; attributes: Record<string, string>; js: string; sha256: string }
      html: string
    }
  | { enabled: false; version: string; bootstrapperVersion: string; reason: DisabledReason }

export function storefrontPayload(settings: SettingsValues, state: EntitlementState, now: number, version: string): StorefrontPayload {
  const d = decision(settings, state, now)
  if (!d.enabled) return { enabled: false, version, bootstrapperVersion: BOOTSTRAPPER_VERSION, reason: d.reason }
  const s = buildSnippet(settings, state)
  if (!s) return { enabled: false, version, bootstrapperVersion: BOOTSTRAPPER_VERSION, reason: 'no_pages' }
  return {
    enabled: true,
    version,
    bootstrapperVersion: s.bootstrapperVersion,
    script: { id: s.attributes.id, attributes: s.attributes, js: s.js, sha256: s.sha256 },
    html: s.html,
  }
}

/** What the admin screen shows under Diagnostics. */
export function diagnostics(settings: SettingsValues, state: EntitlementState, now: number, siteUsed: string | null) {
  const d = decision(settings, state, now)
  const s = buildSnippet(settings, state)
  const channel = effectiveChannel(settings, state)
  return {
    enabled: d.enabled,
    reason: d.enabled ? null : d.reason,
    channel,
    channelSource: settings.channel === 'dashboard' ? (state.channel ? 'dashboard' : 'default') : 'manual',
    shieldUrl: shieldUrl(channel, state.cdnBase),
    cdnBase: state.cdnBase ?? CDN_BASE,
    bootstrapperVersion: BOOTSTRAPPER_VERSION,
    patterns: patternSources(settings.pages, parseCustomPatterns(settings.custom_patterns)),
    inlineRules: s?.inlineRules ?? 0,
    inlineGtm: s?.inlineGtm ?? 0,
    cspHash: s?.sha256 ?? null,
    scriptBytes: s ? Buffer.byteLength(s.js, 'utf8') : 0,
    siteUrl: siteUsed,
    nextCheckAt: state.checkedAt === null ? null : state.checkedAt + settings.revalidate_hours * 3_600_000,
  }
}
