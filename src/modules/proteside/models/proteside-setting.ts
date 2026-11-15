import { model } from "@medusajs/framework/utils"

/**
 * One row per Medusa installation: the merchant's settings plus the cached entitlement state
 * (`state`, written only by the re-check, never on the storefront request path).
 */
const ProtesideSetting = model.define("proteside_setting", {
  id: model.id({ prefix: "pside" }).primaryKey(),
  sdk_key: model.text().nullable(),
  site_url: model.text().nullable(),
  pages: model.json().nullable(),
  custom_patterns: model.text().nullable(),
  channel: model.enum(["dashboard", "stable", "latest"]).default("dashboard"),
  calibration: model.number().nullable(),
  revalidate_hours: model.number().default(12),
  embed_rules: model.boolean().default(true),
  state: model.json().nullable(),
})

export default ProtesideSetting
