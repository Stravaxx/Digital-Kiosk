import type { AppConfig } from "./config.js"
import type { DataSource } from "typeorm"
import type { UserEntity } from "./db/entities.js"
import type { PlayerRealtimeHub } from "./realtime.js"

declare module "fastify" {
  interface FastifyInstance {
    config: AppConfig
    db: DataSource
    realtime: PlayerRealtimeHub
  }

  interface FastifyRequest {
    auth: {
      user: UserEntity
      activeInstanceId: string
      sessionIdHash: string
      csrfHash: string
    } | null
    deviceAuth: {
      deviceId: string
      screenId: string
      tokenId: string
      instanceId: string | null
    } | null
    apiKeyAuth: {
      credentialId: string
      ownerType: string
      ownerId: string
      scopes: string[]
      instanceId: string | null
      authMethod?: "bearer" | "signature"
      mobileSigningPublicKey?: string
    } | null
    desktopMonitorAuth: {
      instanceId: string
    } | null
    mobileRawBody?: Buffer
    mobileProofId?: string
  }
}
