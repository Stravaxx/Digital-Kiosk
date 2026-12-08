import { EntitySchema } from "typeorm"

export type UserEntity = {
  username: string
  displayName: string
  passwordHash: string
  role: string
  locale: string
  permissions: string[]
  groupIds: string[]
  disabled: boolean
  createdAt: Date
  updatedAt: Date
}

export type InstanceEntity = {
  id: string
  name: string
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

export type InstanceMembershipEntity = {
  instanceId: string
  username: string
  role: string
  permissions: string[]
  groupIds: string[]
  disabled: boolean
  createdAt: Date
  updatedAt: Date
}

export type SessionEntity = {
  idHash: string
  username: string
  activeInstanceId?: string | null
  publicId?: string | null
  userAgent?: string | null
  csrfHash: string
  expiresAt: Date
  lastSeenAt: Date
  createdAt: Date
}

export type PasswordResetTokenEntity = {
  idHash: string
  username: string
  expiresAt: Date
  usedAt: Date | null
  createdAt: Date
}

export type ResourceEntity = {
  id: string
  instanceId?: string | null
  kind: string
  name: string
  data: Record<string, unknown>
  version: number
  publishedData?: Record<string, unknown> | null
  publishedName?: string | null
  publishedVersion?: number | null
  publishedAt?: Date | null
  createdAt: Date
  updatedAt: Date
}

export type AssetEntity = {
  id: string
  instanceId?: string | null
  originalName: string
  storedName: string
  mime: string
  size: number
  sha256: string
  status: "ready" | "quarantined" | "failed"
  metadata: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

export type AuditEntity = {
  id: string
  instanceId?: string | null
  actor: string | null
  action: string
  resource: string
  resourceId: string | null
  outcome: "success" | "failure"
  requestId: string
  ip: string | null
  details: Record<string, unknown>
  createdAt: Date
}

export type PairingTicketEntity = {
  id: string
  instanceId?: string | null
  deviceId: string
  deviceName: string
  platform: string
  publicKey: string
  pinHash: string
  nonceHash: string
  state:
    | "pending"
    | "approved"
    | "claimed"
    | "renewal-challenge"
    | "rejected"
    | "revoked"
    | "expired"
  attemptCount: number
  deviceFingerprint: string | null
  approvedBy: string | null
  screenId: string | null
  expiresAt: Date
  createdAt: Date
  updatedAt: Date
}

export type DeviceTokenEntity = {
  id: string
  instanceId?: string | null
  deviceId: string
  screenId: string
  tokenHash: string
  revokedAt: Date | null
  lastSeenAt: Date | null
  createdAt: Date
}

export type CommandEntity = {
  id: string
  instanceId?: string | null
  screenId: string
  command: string
  payload: Record<string, unknown>
  idempotencyKey: string
  state: "pending" | "acknowledged" | "failed"
  result: Record<string, unknown>
  createdBy: string
  createdAt: Date
  acknowledgedAt: Date | null
}

export type LogEntity = {
  id: string
  instanceId?: string | null
  level: "debug" | "info" | "warn" | "error"
  source: string
  message: string
  context: Record<string, unknown>
  createdAt: Date
}

export type ApiCredentialEntity = {
  id: string
  instanceId?: string | null
  ownerType: string
  ownerId: string
  tokenHash: string
  scopes: string[]
  expiresAt: Date | null
  revokedAt: Date | null
  createdAt: Date
  lastUsedAt: Date | null
}

const timestamps = {
  createdAt: { type: Date, createDate: true },
  updatedAt: { type: Date, updateDate: true },
} as const

export const User = new EntitySchema<UserEntity>({
  name: "User",
  tableName: "users",
  columns: {
    username: { type: String, length: 80, primary: true },
    displayName: { type: String, length: 120 },
    passwordHash: { type: String, length: 255 },
    role: { type: String, length: 40 },
    locale: { type: String, length: 35, default: "fr" },
    permissions: { type: "simple-json" },
    groupIds: { type: "simple-json" },
    disabled: { type: Boolean, default: false },
    ...timestamps,
  },
})

export const Instance = new EntitySchema<InstanceEntity>({
  name: "Instance",
  tableName: "instances",
  indices: [
    {
      name: "uq_instances_name",
      columns: ["name"],
      unique: true,
    },
  ],
  columns: {
    id: { type: String, length: 36, primary: true },
    name: { type: String, length: 120 },
    createdBy: { type: String, length: 80 },
    ...timestamps,
  },
})

export const InstanceMembership = new EntitySchema<InstanceMembershipEntity>({
  name: "InstanceMembership",
  tableName: "instance_memberships",
  columns: {
    instanceId: { type: String, length: 36, primary: true },
    username: { type: String, length: 80, primary: true },
    role: { type: String, length: 40 },
    permissions: { type: "simple-json" },
    groupIds: { type: "simple-json" },
    disabled: { type: Boolean, default: false },
    ...timestamps,
  },
  indices: [
    { name: "idx_instance_memberships_username", columns: ["username"] },
  ],
})

export const Session = new EntitySchema<SessionEntity>({
  name: "Session",
  tableName: "sessions",
  columns: {
    idHash: { type: String, length: 64, primary: true },
    username: { type: String, length: 80 },
    activeInstanceId: { type: String, length: 36, nullable: true },
    publicId: { type: String, length: 36, nullable: true },
    userAgent: { type: String, length: 512, nullable: true },
    csrfHash: { type: String, length: 64 },
    expiresAt: { type: Date },
    lastSeenAt: { type: Date },
    createdAt: { type: Date, createDate: true },
  },
  indices: [
    { name: "idx_sessions_public_id", columns: ["publicId"], unique: true },
  ],
})

export const PasswordResetToken = new EntitySchema<PasswordResetTokenEntity>({
  name: "PasswordResetToken",
  tableName: "password_reset_tokens",
  columns: {
    idHash: { type: String, length: 64, primary: true },
    username: { type: String, length: 80 },
    expiresAt: { type: Date },
    usedAt: { type: Date, nullable: true },
    createdAt: { type: Date, createDate: true },
  },
  indices: [
    {
      name: "idx_password_reset_username",
      columns: ["username"],
    },
  ],
})

export const ResourceRecord = new EntitySchema<ResourceEntity>({
  name: "ResourceRecord",
  tableName: "resource_records",
  columns: {
    id: { type: String, length: 36, primary: true },
    instanceId: { type: String, length: 36, nullable: true },
    kind: { type: String, length: 60 },
    name: { type: String, length: 180 },
    data: { type: "simple-json" },
    version: { type: Number, default: 1 },
    publishedData: { type: "simple-json", nullable: true },
    publishedName: { type: String, length: 180, nullable: true },
    publishedVersion: { type: Number, nullable: true },
    publishedAt: { type: Date, nullable: true },
    ...timestamps,
  },
  indices: [{ name: "idx_resource_kind_name", columns: ["kind", "name"] }],
})

export const Asset = new EntitySchema<AssetEntity>({
  name: "Asset",
  tableName: "assets",
  columns: {
    id: { type: String, length: 36, primary: true },
    instanceId: { type: String, length: 36, nullable: true },
    originalName: { type: String, length: 255 },
    storedName: { type: String, length: 255, unique: true },
    mime: { type: String, length: 160 },
    size: { type: Number },
    sha256: { type: String, length: 64 },
    status: { type: String, length: 24 },
    metadata: { type: "simple-json" },
    ...timestamps,
  },
})

export const Audit = new EntitySchema<AuditEntity>({
  name: "Audit",
  tableName: "audit_entries",
  columns: {
    id: { type: String, length: 36, primary: true },
    instanceId: { type: String, length: 36, nullable: true },
    actor: { type: String, length: 80, nullable: true },
    action: { type: String, length: 120 },
    resource: { type: String, length: 120 },
    resourceId: { type: String, length: 180, nullable: true },
    outcome: { type: String, length: 16 },
    requestId: { type: String, length: 120 },
    ip: { type: String, length: 80, nullable: true },
    details: { type: "simple-json" },
    createdAt: { type: Date, createDate: true },
  },
})

export const PairingTicket = new EntitySchema<PairingTicketEntity>({
  name: "PairingTicket",
  tableName: "pairing_tickets",
  columns: {
    id: { type: String, length: 36, primary: true },
    instanceId: { type: String, length: 36, nullable: true },
    deviceId: { type: String, length: 180 },
    deviceName: { type: String, length: 180 },
    platform: { type: String, length: 80 },
    publicKey: { type: "text" },
    pinHash: { type: String, length: 64 },
    nonceHash: { type: String, length: 64 },
    state: { type: String, length: 20 },
    attemptCount: { type: Number, default: 0 },
    deviceFingerprint: { type: String, length: 64, nullable: true },
    approvedBy: { type: String, length: 80, nullable: true },
    screenId: { type: String, length: 36, nullable: true },
    expiresAt: { type: Date },
    ...timestamps,
  },
})

export const DeviceToken = new EntitySchema<DeviceTokenEntity>({
  name: "DeviceToken",
  tableName: "device_tokens",
  columns: {
    id: { type: String, length: 36, primary: true },
    instanceId: { type: String, length: 36, nullable: true },
    deviceId: { type: String, length: 180 },
    screenId: { type: String, length: 36 },
    tokenHash: { type: String, length: 64, unique: true },
    revokedAt: { type: Date, nullable: true },
    lastSeenAt: { type: Date, nullable: true },
    createdAt: { type: Date, createDate: true },
  },
})

export const Command = new EntitySchema<CommandEntity>({
  name: "Command",
  tableName: "screen_commands",
  columns: {
    id: { type: String, length: 36, primary: true },
    instanceId: { type: String, length: 36, nullable: true },
    screenId: { type: String, length: 36 },
    command: { type: String, length: 80 },
    payload: { type: "simple-json" },
    idempotencyKey: { type: String, length: 180, unique: true },
    state: { type: String, length: 24 },
    result: { type: "simple-json" },
    createdBy: { type: String, length: 80 },
    createdAt: { type: Date, createDate: true },
    acknowledgedAt: { type: Date, nullable: true },
  },
})

export const LogEntry = new EntitySchema<LogEntity>({
  name: "LogEntry",
  tableName: "logs",
  columns: {
    id: { type: String, length: 36, primary: true },
    instanceId: { type: String, length: 36, nullable: true },
    level: { type: String, length: 12 },
    source: { type: String, length: 120 },
    message: { type: "text" },
    context: { type: "simple-json" },
    createdAt: { type: Date, createDate: true },
  },
})

export const ApiCredential = new EntitySchema<ApiCredentialEntity>({
  name: "ApiCredential",
  tableName: "api_credentials",
  columns: {
    id: { type: String, length: 36, primary: true },
    instanceId: { type: String, length: 36, nullable: true },
    ownerType: { type: String, length: 40 },
    ownerId: { type: String, length: 180 },
    tokenHash: { type: String, length: 64, unique: true },
    scopes: { type: "simple-json" },
    expiresAt: { type: Date, nullable: true },
    revokedAt: { type: Date, nullable: true },
    createdAt: { type: Date, createDate: true },
    lastUsedAt: { type: Date, nullable: true },
  },
  indices: [
    { name: "idx_api_credentials_owner", columns: ["ownerType", "ownerId"] },
  ],
})

export const entities = [
  User,
  Instance,
  InstanceMembership,
  Session,
  PasswordResetToken,
  ResourceRecord,
  Asset,
  Audit,
  PairingTicket,
  DeviceToken,
  Command,
  LogEntry,
  ApiCredential,
]
