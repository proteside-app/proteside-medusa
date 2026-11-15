/** Version of this plugin. Keep in sync with package.json (tests/constants.test.ts checks it). */
export const PLUGIN_VERSION = '1.0.0'

/** Value sent as `platform` to the Proteside status endpoint. */
export const PLATFORM = 'medusa'

export const CDN_BASE = 'https://cdn.proteside.com/v1'
export const SDK_API_URL = 'https://app.proteside.com/api/sdk'
export const DASHBOARD_URL = 'https://app.proteside.com'

/** Public SDK key. It already appears in the storefront HTML: it is not a secret. */
export const SDK_KEY_RE = /^pk_(live|test)_[0-9a-f]{32}$/
export const GTM_ID_RE = /^GTM-[A-Z0-9]{4,10}$/

/** The entitlement re-check runs every 6, 12 or 24 hours (default 12). */
export const REVALIDATE_HOURS = [6, 12, 24] as const
export type RevalidateHours = (typeof REVALIDATE_HOURS)[number]
export const DEFAULT_REVALIDATE_HOURS: RevalidateHours = 12

/** `data-calibration` is accepted by the SDK between 10 and 120 seconds. */
export const CALIBRATION_MIN = 10
export const CALIBRATION_MAX = 120

/** While Proteside cannot be reached, the last active/grace answer is honoured for 48 hours. */
export const TOLERANCE_MS = 48 * 60 * 60 * 1000
export const REQUEST_TIMEOUT_MS = 5_000

/** Attributes that stop cache and optimizer layers (Cloudflare Rocket Loader, etc.) from moving the inline tag. */
export const INLINE_TAG_ATTRS: Record<string, string> = {
  'data-cfasync': 'false',
  'data-no-optimize': '1',
  'data-nowprocket': '',
  'data-pagespeed-no-defer': '',
}

export type ReleaseChannel = 'stable' | 'latest'
export type ChannelSetting = 'dashboard' | ReleaseChannel
