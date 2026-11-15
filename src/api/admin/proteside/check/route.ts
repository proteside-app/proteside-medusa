import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PROTESIDE_MODULE } from "../../../../modules/proteside"
import type ProtesideModuleService from "../../../../modules/proteside/service"

/** POST /admin/proteside/check: "Check status" button. Re-checks status and rules now. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service: ProtesideModuleService = req.scope.resolve(PROTESIDE_MODULE)
  const r = await service.revalidate({ force: true })
  res.setHeader("Cache-Control", "no-store")
  res.json({ ...(await service.adminView()), checked: r.checked })
}
