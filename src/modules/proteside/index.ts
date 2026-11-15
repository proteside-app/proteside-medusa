import { Module } from "@medusajs/framework/utils"
import ProtesideModuleService from "./service"

export const PROTESIDE_MODULE = "proteside"

export default Module(PROTESIDE_MODULE, {
  service: ProtesideModuleService,
})
