import { MedusaService } from "@medusajs/framework/utils"
import ProtesideSetting from "./models/proteside-setting"
import { PLUGIN_VERSION } from "../../lib/constants"
import { planLabel } from "../../lib/plan"
import {
  applyConfig,
  applyStatus,
  EMPTY_STATE,
  fetchConfig,
  fetchStatus,
  isDue,
  normalizeState,
  type EntitlementState,
  type FetchLike,
} from "../../lib/entitlement"
import {
  diagnostics,
  normalizeSettings,
  normalizeSiteUrl,
  storefrontPayload,
  validateUpdate,
  type SettingsValues,
  type StorefrontPayload,
  type ValidationError,
} from "../../lib/settings"

export type ProtesideModuleOptions = {
  /** Storefront URL sent to Proteside as `site` when the admin field is empty. */
  storefrontUrl?: string
  /**
   * Base of the Proteside SDK API used by the server-side checks. Only for tests: accepted only when it
   * is an https://*.proteside.com address or http://localhost / 127.0.0.1. The browser always uses
   * https://app.proteside.com/api/sdk.
   */
  apiBase?: string
}

type Row = {
  id: string
  sdk_key: string | null
  site_url: string | null
  pages: Record<string, unknown> | null
  custom_patterns: string | null
  channel: "dashboard" | "stable" | "latest"
  calibration: number | null
  revalidate_hours: number
  embed_rules: boolean
  state: Record<string, unknown> | null
  updated_at?: Date | string
}

export type CheckResult = { checked: boolean; state: EntitlementState }

function allowedApiBase(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  if (/^https:\/\/([a-z0-9-]+\.)*proteside\.com(\/[A-Za-z0-9._~/-]*)?$/i.test(value)) return value
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/i.test(value)) return value
  return undefined
}

class ProtesideModuleService extends MedusaService({ ProtesideSetting }) {
  protected readonly options_: ProtesideModuleOptions
  /** Single-flight guard: one re-check at a time per process. */
  private inflight_: Promise<CheckResult> | null = null
  /** Tests can swap the HTTP client. */
  fetchImpl_: FetchLike | undefined

  constructor(container: Record<string, unknown>, options: ProtesideModuleOptions = {}) {
    // eslint-disable-next-line prefer-rest-params
    super(...arguments)
    this.options_ = options ?? {}
  }

  private async row_(): Promise<Row> {
    const [row] = (await this.listProtesideSettings({}, { take: 1, order: { created_at: "ASC" } })) as unknown as Row[]
    if (row) return row
    return (await this.createProtesideSettings({})) as unknown as Row
  }

  async getSettings(): Promise<{ id: string; settings: SettingsValues; state: EntitlementState }> {
    const row = await this.row_()
    return { id: row.id, settings: normalizeSettings(row), state: normalizeState(row.state) }
  }

  /** `site` sent to Proteside: admin field → plugin option → first STORE_CORS origin. */
  resolveSite(settings: SettingsValues): string | null {
    if (settings.site_url) return settings.site_url
    const fromOption = normalizeSiteUrl(this.options_.storefrontUrl)
    if (fromOption) return fromOption
    const cors = (process.env.STORE_CORS ?? "").split(",").map((s) => s.trim())
    for (const c of cors) {
      const u = normalizeSiteUrl(c)
      if (u && !/docs\.medusajs\.com$/i.test(u)) return u
    }
    return null
  }

  async saveSettings(
    input: unknown,
  ): Promise<{ ok: true; settings: SettingsValues; state: EntitlementState; checked: boolean } | { ok: false; errors: ValidationError[] }> {
    const { id, settings, state } = await this.getSettings()
    const v = validateUpdate(input, settings)
    if (!v.ok) return v
    // A new key starts from scratch: the previous key's answer says nothing about this one.
    const nextState = v.keyChanged ? { ...EMPTY_STATE } : state
    await this.updateProtesideSettings({
      id,
      sdk_key: v.values.sdk_key,
      site_url: v.values.site_url,
      pages: v.values.pages,
      custom_patterns: v.values.custom_patterns,
      channel: v.values.channel,
      calibration: v.values.calibration,
      revalidate_hours: v.values.revalidate_hours,
      embed_rules: v.values.embed_rules,
      state: nextState as unknown as Record<string, unknown>,
    })
    if (!v.values.sdk_key) return { ok: true, settings: v.values, state: nextState, checked: false }
    // Saving re-checks the status, as the merchant expects to see the result right away.
    const r = await this.revalidate({ force: true })
    return { ok: true, settings: v.values, state: r.state, checked: r.checked }
  }

  /**
   * GET /api/sdk/status, then GET /api/sdk/config when the store is entitled. Runs on save, from the
   * scheduled job when due, and from the admin "Check status" button. Never on a storefront request.
   */
  async revalidate({ force = false }: { force?: boolean } = {}): Promise<CheckResult> {
    if (this.inflight_) return this.inflight_
    this.inflight_ = this.revalidate__(force).finally(() => {
      this.inflight_ = null
    })
    return this.inflight_
  }

  private async revalidate__(force: boolean): Promise<CheckResult> {
    const { id, settings, state } = await this.getSettings()
    const now = Date.now()
    if (!settings.sdk_key) return { checked: false, state }
    if (!force && !isDue(state, settings.revalidate_hours, now)) return { checked: false, state }

    const site = this.resolveSite(settings) ?? "unknown"
    const client = { fetchImpl: this.fetchImpl_, apiBase: allowedApiBase(this.options_.apiBase) }
    let next = applyStatus(state, await fetchStatus({ key: settings.sdk_key, site }, client), now)
    if (next.status === "active" || next.status === "grace") {
      next = applyConfig(next, await fetchConfig({ key: settings.sdk_key, site }, client), now)
    }
    await this.updateProtesideSettings({ id, state: next as unknown as Record<string, unknown> })
    return { checked: true, state: next }
  }

  async storefront(): Promise<StorefrontPayload> {
    const { settings, state } = await this.getSettings()
    return storefrontPayload(settings, state, Date.now(), PLUGIN_VERSION)
  }

  async adminView() {
    const { settings, state } = await this.getSettings()
    const now = Date.now()
    const site = this.resolveSite(settings)
    return {
      version: PLUGIN_VERSION,
      settings,
      state: {
        status: state.status,
        plan: planLabel(state.plan),
        graceUntil: state.graceUntil,
        domainMismatch: state.domainMismatch,
        checkedAt: state.checkedAt,
        lastSuccessAt: state.lastSuccessAt,
        httpCode: state.httpCode,
        message: state.message,
        connectionError: state.connectionError,
        configCheckedAt: state.configCheckedAt,
      },
      diagnostics: diagnostics(settings, state, now, site),
    }
  }
}

export default ProtesideModuleService
