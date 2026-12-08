import {
  Table,
  TableColumn,
  TableIndex,
  type MigrationInterface,
  type QueryRunner,
} from "typeorm"

const legacyInstanceId = "default"

function column(
  name: string,
  type: string,
  options: Partial<TableColumn> = {},
) {
  return new TableColumn({ name, type, ...options })
}

export class MultiInstance1700000004000 implements MigrationInterface {
  name = "MultiInstance1700000004000"

  async up(queryRunner: QueryRunner) {
    const dateType =
      queryRunner.connection.options.type === "postgres"
        ? "timestamp"
        : "datetime"

    if (!(await queryRunner.hasTable("instances"))) {
      await queryRunner.createTable(
        new Table({
          name: "instances",
          columns: [
            column("id", "varchar", { length: "36", isPrimary: true }),
            column("name", "varchar", { length: "120" }),
            column("createdBy", "varchar", { length: "80" }),
            column("createdAt", dateType),
            column("updatedAt", dateType),
          ],
        }),
      )
    }
    if (!(await queryRunner.hasTable("instance_memberships"))) {
      await queryRunner.createTable(
        new Table({
          name: "instance_memberships",
          columns: [
            column("instanceId", "varchar", { length: "36", isPrimary: true }),
            column("username", "varchar", { length: "80", isPrimary: true }),
            column("role", "varchar", { length: "40" }),
            column("permissions", "text"),
            column("groupIds", "text"),
            column("disabled", "boolean"),
            column("createdAt", dateType),
            column("updatedAt", dateType),
          ],
          indices: [
            new TableIndex({
              name: "idx_instance_memberships_username",
              columnNames: ["username"],
            }),
          ],
        }),
      )
    } else if (
      !(await queryRunner.getTable("instance_memberships"))?.indices.some(
        (index) => index.name === "idx_instance_memberships_username",
      )
    ) {
      await queryRunner.createIndex(
        "instance_memberships",
        new TableIndex({
          name: "idx_instance_memberships_username",
          columnNames: ["username"],
        }),
      )
    }

    const tenantColumns: Record<string, string[]> = {
      sessions: ["activeInstanceId"],
      resource_records: ["instanceId"],
      assets: ["instanceId"],
      audit_entries: ["instanceId"],
      pairing_tickets: ["instanceId"],
      device_tokens: ["instanceId"],
      screen_commands: ["instanceId"],
      logs: ["instanceId"],
      api_credentials: ["instanceId"],
    }
    for (const [tableName, columns] of Object.entries(tenantColumns)) {
      for (const columnName of columns) {
        const table = await queryRunner.getTable(tableName)
        if (!table) {
          throw new Error(
            `Cannot add tenant column ${tableName}.${columnName}: table is missing.`,
          )
        }
        if (!table.findColumnByName(columnName)) {
          await queryRunner.addColumn(
            table,
            column(columnName, "varchar", { length: "36", isNullable: true }),
          )
        }
      }
    }

    const now = "CURRENT_TIMESTAMP"
    await queryRunner.query(
      `INSERT INTO instances (id, name, createdBy, createdAt, updatedAt)
       SELECT '${legacyInstanceId}', 'Instance Digital Kiosk', 'system', ${now}, ${now}
       WHERE NOT EXISTS (SELECT 1 FROM instances WHERE id = '${legacyInstanceId}')`,
    )
    await queryRunner.query(
      `INSERT INTO instance_memberships
        (instanceId, username, role, permissions, groupIds, disabled, createdAt, updatedAt)
       SELECT '${legacyInstanceId}', users.username, users.role, users.permissions,
         users.groupIds, users.disabled, ${now}, ${now}
       FROM users
       WHERE NOT EXISTS (
         SELECT 1 FROM instance_memberships
         WHERE instanceId = '${legacyInstanceId}'
           AND username = users.username
       )`,
    )
    await queryRunner.query(
      `UPDATE sessions SET activeInstanceId = '${legacyInstanceId}' WHERE activeInstanceId IS NULL`,
    )
    await queryRunner.query(
      `UPDATE resource_records SET instanceId = '${legacyInstanceId}' WHERE kind <> 'oidc-identity' AND instanceId IS NULL`,
    )
    for (const tableName of [
      "assets",
      "audit_entries",
      "pairing_tickets",
      "device_tokens",
      "screen_commands",
      "logs",
      "api_credentials",
    ]) {
      await queryRunner.query(
        `UPDATE ${tableName} SET instanceId = '${legacyInstanceId}' WHERE instanceId IS NULL`,
      )
    }

    for (const tableName of [
      "resource_records",
      "assets",
      "audit_entries",
      "pairing_tickets",
      "device_tokens",
      "screen_commands",
      "logs",
      "api_credentials",
    ]) {
      const indexName = `idx_${tableName}_instance`
      const table = await queryRunner.getTable(tableName)
      if (!table) {
        throw new Error(`Cannot create tenant index: ${tableName} is missing.`)
      }
      if (!table.indices.some((index) => index.name === indexName)) {
        await queryRunner.createIndex(
          table,
          new TableIndex({
            name: indexName,
            columnNames: ["instanceId"],
          }),
        )
      }
    }
  }

  async down(queryRunner: QueryRunner) {
    for (const tableName of [
      "resource_records",
      "assets",
      "audit_entries",
      "pairing_tickets",
      "device_tokens",
      "screen_commands",
      "logs",
      "api_credentials",
    ]) {
      await queryRunner.dropIndex(tableName, `idx_${tableName}_instance`)
      await queryRunner.dropColumn(tableName, "instanceId")
    }
    await queryRunner.dropColumn("sessions", "activeInstanceId")
    await queryRunner.dropTable("instance_memberships")
    await queryRunner.dropTable("instances")
  }
}
