import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PROTESIDE_MODULE } from "../../../../modules/proteside"
import type ProtesideModuleService from "../../../../modules/proteside/service"

/**
 * GET /store/proteside/snippet: the inline script the storefront prints first in <head>.
 *
 * Reads the cached settings and state from the database; it never calls Proteside. Like every
 * /store route it needs the storefront's publishable API key (x-publishable-api-key header).
 * The answer is the same for every visitor, so it can be cached for a short time.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service: ProtesideModuleService = req.scope.resolve(PROTESIDE_MODULE)
  const payload = await service.storefront()
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  res.json(payload)
}
