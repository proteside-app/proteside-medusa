import type { MedusaContainer } from "@medusajs/framework/types"
import { PROTESIDE_MODULE } from "../modules/proteside"
import type ProtesideModuleService from "../modules/proteside/service"

/**
 * Runs every hour and re-checks the Proteside status and rules when the interval chosen in the
 * admin (6, 12 or 24 hours) has elapsed. Errors are logged and never thrown, so a Proteside outage
 * cannot break the Medusa job runner.
 */
export default async function protesideRevalidate(container: MedusaContainer) {
  const logger = container.resolve("logger")
  try {
    const service: ProtesideModuleService = container.resolve(PROTESIDE_MODULE)
    const r = await service.revalidate()
    if (r.checked) {
      logger.info(
        `[proteside] status ${r.state.status}` + (r.state.connectionError ? ` (connection error: ${r.state.message ?? "unknown"})` : ""),
      )
    }
  } catch (err) {
    logger.warn(`[proteside] status check failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

export const config = {
  name: "proteside-revalidate",
  schedule: "0 * * * *",
}
