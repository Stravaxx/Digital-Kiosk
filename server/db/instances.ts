import type { DataSource } from "typeorm"
import { Instance } from "./entities.js"

import { createHash } from "node:crypto"

export const DEFAULT_INSTANCE_ID = "default"

export function instanceResourceId(instanceId: string, resourceId: string) {
  if (instanceId === DEFAULT_INSTANCE_ID) return resourceId
  return createHash("sha256")
    .update(`digital-kiosk:${instanceId}:${resourceId}`)
    .digest("hex")
    .slice(0, 36)
}

export async function ensureDefaultInstance(db: DataSource) {
  const instances = db.getRepository(Instance)
  if (await instances.exist({ where: { id: DEFAULT_INSTANCE_ID } })) return
  const now = new Date()
  await instances.save({
    id: DEFAULT_INSTANCE_ID,
    name: "Instance Digital Kiosk",
    createdBy: "system",
    createdAt: now,
    updatedAt: now,
  })
}
