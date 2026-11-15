import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PROTESIDE_MODULE } from "../../../modules/proteside"
import type ProtesideModuleService from "../../../modules/proteside/service"

/** GET /admin/proteside: settings, connection status and diagnostics for the admin screen. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProtesideModuleService = req.scope.resolve(PROTESIDE_MODULE)
  res.setHeader("Cache-Control", "no-store")
  res.json(await service.adminView())
}

/**
 * POST /admin/proteside: saves the settings (only the fields sent) and, when there is a key,
 * re-checks the status right away.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProtesideModuleService = req.scope.resolve(PROTESIDE_MODULE)
  const result = await service.saveSettings(req.body)
  res.setHeader("Cache-Control", "no-store")
  if (!result.ok) {
    res.status(400).json({ type: "invalid_data", errors: result.errors })
    return
  }
  res.json({ ...(await service.adminView()), checked: result.checked })
}
