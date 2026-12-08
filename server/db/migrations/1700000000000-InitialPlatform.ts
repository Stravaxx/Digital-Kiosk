import {
  Table,
  TableColumn,
  TableIndex,
  type MigrationInterface,
  type QueryRunner,
} from "typeorm"

function column(
  name: string,
  type: string,
  options: Partial<TableColumn> = {},
) {
  return new TableColumn({ name, type, ...options })
}

export class InitialPlatform1700000000000 implements MigrationInterface {
  name = "InitialPlatform1700000000000"

  async up(queryRunner: QueryRunner) {
    const dateType =
      queryRunner.connection.options.type === "postgres"
        ? "timestamp"
        : "datetime"
    const jsonType = "text"

    await queryRunner.createTable(
      new Table({
        name: "users",
        columns: [
          column("username", "varchar", { length: "80", isPrimary: true }),
          column("displayName", "varchar", { length: "120" }),
          column("passwordHash", "varchar", { length: "255" }),
          column("role", "varchar", { length: "20" }),
          column("permissions", jsonType),
          column("groupIds", jsonType),
          column("disabled", "boolean"),
          column("createdAt", dateType),
          column("updatedAt", dateType),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "sessions",
        columns: [
          column("idHash", "varchar", { length: "64", isPrimary: true }),
          column("username", "varchar", { length: "80" }),
          column("csrfHash", "varchar", { length: "64" }),
          column("expiresAt", dateType),
          column("lastSeenAt", dateType),
          column("createdAt", dateType),
        ],
        indices: [
          new TableIndex({
            name: "idx_sessions_username",
            columnNames: ["username"],
          }),
          new TableIndex({
            name: "idx_sessions_expires",
            columnNames: ["expiresAt"],
          }),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "resource_records",
        columns: [
          column("id", "varchar", { length: "36", isPrimary: true }),
          column("kind", "varchar", { length: "60" }),
          column("name", "varchar", { length: "180" }),
          column("data", jsonType),
          column("version", "integer"),
          column("createdAt", dateType),
          column("updatedAt", dateType),
        ],
        indices: [
          new TableIndex({ name: "idx_resource_kind", columnNames: ["kind"] }),
          new TableIndex({
            name: "idx_resource_kind_name",
            columnNames: ["kind", "name"],
          }),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "assets",
        columns: [
          column("id", "varchar", { length: "36", isPrimary: true }),
          column("originalName", "varchar", { length: "255" }),
          column("storedName", "varchar", { length: "255", isUnique: true }),
          column("mime", "varchar", { length: "160" }),
          column("size", "bigint"),
          column("sha256", "varchar", { length: "64" }),
          column("status", "varchar", { length: "24" }),
          column("metadata", jsonType),
          column("createdAt", dateType),
          column("updatedAt", dateType),
        ],
        indices: [
          new TableIndex({
            name: "idx_assets_sha256",
            columnNames: ["sha256"],
          }),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "audit_entries",
        columns: [
          column("id", "varchar", { length: "36", isPrimary: true }),
          column("actor", "varchar", { length: "80", isNullable: true }),
          column("action", "varchar", { length: "120" }),
          column("resource", "varchar", { length: "120" }),
          column("resourceId", "varchar", { length: "180", isNullable: true }),
          column("outcome", "varchar", { length: "16" }),
          column("requestId", "varchar", { length: "120" }),
          column("ip", "varchar", { length: "80", isNullable: true }),
          column("details", jsonType),
          column("createdAt", dateType),
        ],
        indices: [
          new TableIndex({
            name: "idx_audit_created",
            columnNames: ["createdAt"],
          }),
          new TableIndex({ name: "idx_audit_actor", columnNames: ["actor"] }),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "pairing_tickets",
        columns: [
          column("id", "varchar", { length: "36", isPrimary: true }),
          column("deviceId", "varchar", { length: "180" }),
          column("deviceName", "varchar", { length: "180" }),
          column("platform", "varchar", { length: "80" }),
          column("publicKey", "text"),
          column("pinHash", "varchar", { length: "64" }),
          column("nonceHash", "varchar", { length: "64" }),
          column("state", "varchar", { length: "20" }),
          column("attempts", "integer"),
          column("approvedBy", "varchar", { length: "80", isNullable: true }),
          column("screenId", "varchar", { length: "36", isNullable: true }),
          column("expiresAt", dateType),
          column("createdAt", dateType),
          column("updatedAt", dateType),
        ],
        indices: [
          new TableIndex({
            name: "idx_pair_device",
            columnNames: ["deviceId"],
          }),
          new TableIndex({
            name: "idx_pair_state_expiry",
            columnNames: ["state", "expiresAt"],
          }),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "device_tokens",
        columns: [
          column("id", "varchar", { length: "36", isPrimary: true }),
          column("deviceId", "varchar", { length: "180" }),
          column("screenId", "varchar", { length: "36" }),
          column("tokenHash", "varchar", { length: "64", isUnique: true }),
          column("revokedAt", dateType, { isNullable: true }),
          column("lastSeenAt", dateType, { isNullable: true }),
          column("createdAt", dateType),
        ],
        indices: [
          new TableIndex({
            name: "idx_device_tokens_device",
            columnNames: ["deviceId"],
          }),
          new TableIndex({
            name: "idx_device_tokens_screen",
            columnNames: ["screenId"],
          }),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "screen_commands",
        columns: [
          column("id", "varchar", { length: "36", isPrimary: true }),
          column("screenId", "varchar", { length: "36" }),
          column("command", "varchar", { length: "80" }),
          column("payload", jsonType),
          column("idempotencyKey", "varchar", {
            length: "180",
            isUnique: true,
          }),
          column("state", "varchar", { length: "24" }),
          column("result", jsonType),
          column("createdBy", "varchar", { length: "80" }),
          column("createdAt", dateType),
          column("acknowledgedAt", dateType, { isNullable: true }),
        ],
        indices: [
          new TableIndex({
            name: "idx_commands_screen",
            columnNames: ["screenId"],
          }),
          new TableIndex({
            name: "idx_commands_state",
            columnNames: ["state"],
          }),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "logs",
        columns: [
          column("id", "varchar", { length: "36", isPrimary: true }),
          column("level", "varchar", { length: "12" }),
          column("source", "varchar", { length: "120" }),
          column("message", "text"),
          column("context", jsonType),
          column("createdAt", dateType),
        ],
        indices: [
          new TableIndex({
            name: "idx_logs_created",
            columnNames: ["createdAt"],
          }),
          new TableIndex({
            name: "idx_logs_source_level",
            columnNames: ["source", "level"],
          }),
        ],
      }),
    )
    await queryRunner.createTable(
      new Table({
        name: "api_credentials",
        columns: [
          column("id", "varchar", { length: "36", isPrimary: true }),
          column("ownerType", "varchar", { length: "40" }),
          column("ownerId", "varchar", { length: "180" }),
          column("tokenHash", "varchar", { length: "64", isUnique: true }),
          column("scopes", jsonType),
          column("expiresAt", dateType, { isNullable: true }),
          column("revokedAt", dateType, { isNullable: true }),
          column("createdAt", dateType),
          column("lastUsedAt", dateType, { isNullable: true }),
        ],
        indices: [
          new TableIndex({
            name: "idx_api_credentials_owner",
            columnNames: ["ownerType", "ownerId"],
          }),
        ],
      }),
    )
  }

  async down(queryRunner: QueryRunner) {
    for (const table of [
      "api_credentials",
      "logs",
      "screen_commands",
      "device_tokens",
      "pairing_tickets",
      "audit_entries",
      "assets",
      "resource_records",
      "sessions",
      "users",
    ]) {
      await queryRunner.dropTable(table, true)
    }
  }
}
