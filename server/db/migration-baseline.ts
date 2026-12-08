import type { DataSource } from "typeorm"

const synchronizedMigrations = [
  { name: "InitialPlatform1700000000000", timestamp: 1700000000000 },
  { name: "ExpandUserRole1700000001000", timestamp: 1700000001000 },
  {
    name: "ProfileAndPasswordRecovery1700000002000",
    timestamp: 1700000002000,
  },
  {
    name: "PairingTicketFingerprint1700000003000",
    timestamp: 1700000003000,
  },
  { name: "SessionClientMetadata1700000007000", timestamp: 1700000007000 },
]

export async function baselineSynchronizedSqliteSchema(dataSource: DataSource) {
  if (dataSource.options.type !== "better-sqlite3") return []

  await dataSource.showMigrations()
  const queryRunner = dataSource.createQueryRunner()
  await queryRunner.connect()

  try {
    if (!(await queryRunner.hasTable("users"))) return []

    const migrationsTable =
      dataSource.options.migrationsTableName || "migrations"
    const migrationsTableName = dataSource.driver.escape(migrationsTable)
    const executed: Array<{ name: string }> = await queryRunner.query(
      `SELECT name FROM ${migrationsTableName} LIMIT 1`,
    )
    if (executed.length > 0) return []

    const missingSchema: string[] = []
    for (const metadata of dataSource.entityMetadatas) {
      const table = await queryRunner.getTable(metadata.tableName)
      if (!table) {
        missingSchema.push(metadata.tableName)
        continue
      }

      for (const column of metadata.columns) {
        if (!table.findColumnByName(column.databaseName)) {
          missingSchema.push(`${metadata.tableName}.${column.databaseName}`)
        }
      }
    }

    const roleLength = Number(
      (await queryRunner.getTable("users"))?.findColumnByName("role")?.length,
    )
    if (!Number.isFinite(roleLength) || roleLength < 40) {
      missingSchema.push("users.role (40 characters)")
    }

    const missingMigrations = synchronizedMigrations.filter(
      ({ name }) =>
        !dataSource.migrations.some((migration) => migration.name === name),
    )
    if (missingMigrations.length > 0) {
      throw new Error(
        "Cannot baseline the synchronized SQLite schema: expected migrations are not registered.",
      )
    }

    if (missingSchema.length > 0) {
      throw new Error(
        `SQLite contains an unversioned, incomplete schema; refusing to baseline it. Missing: ${missingSchema.join(", ")}.`,
      )
    }

    await queryRunner.startTransaction()
    try {
      for (const migration of synchronizedMigrations) {
        await queryRunner.query(
          `INSERT INTO ${migrationsTableName} (timestamp, name) VALUES (?, ?)`,
          [migration.timestamp, migration.name],
        )
      }
      await queryRunner.commitTransaction()
    } catch (error) {
      await queryRunner.rollbackTransaction()
      throw error
    }

    return synchronizedMigrations.map(({ name }) => name)
  } finally {
    await queryRunner.release()
  }
}
