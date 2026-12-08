import {
  TableIndex,
  type MigrationInterface,
  type QueryRunner,
} from "typeorm"

type InstanceNameRow = {
  id: string
  name: string
}

export class UniqueInstanceName1700000005000 implements MigrationInterface {
  name = "UniqueInstanceName1700000005000"

  async up(queryRunner: QueryRunner) {
    const table = await queryRunner.getTable("instances")
    if (!table) {
      throw new Error("Cannot enforce unique instance names: instances is missing.")
    }

    const rows = (await queryRunner.query(
      "SELECT id, name FROM instances ORDER BY createdAt, id",
    )) as InstanceNameRow[]
    const usedNames = new Set<string>()
    for (const row of rows) {
      const original = row.name.trim() || "Instance Digital Kiosk"
      let candidate = original
      let suffix = 2
      while (usedNames.has(candidate.toLocaleLowerCase("en-US"))) {
        const ending = ` (${suffix})`
        candidate = `${original.slice(0, 120 - ending.length)}${ending}`
        suffix += 1
      }
      usedNames.add(candidate.toLocaleLowerCase("en-US"))
      if (candidate === row.name) continue
      if (queryRunner.connection.options.type === "postgres") {
        await queryRunner.query(
          "UPDATE instances SET name = $1 WHERE id = $2",
          [candidate, row.id],
        )
      } else {
        await queryRunner.query(
          "UPDATE instances SET name = ? WHERE id = ?",
          [candidate, row.id],
        )
      }
    }

    if (!table.indices.some((index) => index.name === "uq_instances_name")) {
      await queryRunner.createIndex(
        table,
        new TableIndex({
          name: "uq_instances_name",
          columnNames: ["name"],
          isUnique: true,
        }),
      )
    }
  }

  async down(queryRunner: QueryRunner) {
    const table = await queryRunner.getTable("instances")
    if (table?.indices.some((index) => index.name === "uq_instances_name")) {
      await queryRunner.dropIndex(table, "uq_instances_name")
    }
  }
}
