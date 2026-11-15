// Calls the plugin's admin routes with the admin session cookie.

export type PageKey = "checkout" | "order_confirmation" | "cart" | "account" | "catalog" | "all_store"

export type Settings = {
  sdk_key: string | null
  site_url: string | null
  pages: Record<PageKey, boolean>
  custom_patterns: string
  channel: "dashboard" | "stable" | "latest"
  calibration: number | null
  revalidate_hours: 6 | 12 | 24
  embed_rules: boolean
}

export type AdminView = {
  version: string
  settings: Settings
  state: {
    status: "active" | "grace" | "suspended" | "inactive" | "invalid" | "unknown"
    plan: string | null
    graceUntil: string | null
    domainMismatch: boolean
    checkedAt: number | null
    lastSuccessAt: number | null
    httpCode: number | null
    message: string | null
    connectionError: boolean
    configCheckedAt: number | null
  }
  diagnostics: {
    enabled: boolean
    reason: "no_key" | "not_verified" | "not_entitled" | "connection_lost" | "no_pages" | null
    channel: "stable" | "latest"
    channelSource: "dashboard" | "default" | "manual"
    shieldUrl: string
    cdnBase: string
    bootstrapperVersion: string
    patterns: string[]
    inlineRules: number
    inlineGtm: number
    cspHash: string | null
    scriptBytes: number
    siteUrl: string | null
    nextCheckAt: number | null
  }
  checked?: boolean
}

export type ApiError = { status: number; errors?: { field: string; code: string }[] }

const BASE = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_BACKEND_URL || "").replace(/\/+$/, "")

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    credentials: "include",
    ...init,
    headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    let body: { errors?: { field: string; code: string }[] } = {}
    try {
      body = await res.json()
    } catch {
      // not JSON
    }
    throw { status: res.status, errors: body.errors } as ApiError
  }
  return (await res.json()) as T
}

export const getView = () => call<AdminView>("/admin/proteside")
export const saveSettings = (body: Partial<Settings>) => call<AdminView>("/admin/proteside", { method: "POST", body: JSON.stringify(body) })
export const checkStatus = () => call<AdminView>("/admin/proteside/check", { method: "POST" })
