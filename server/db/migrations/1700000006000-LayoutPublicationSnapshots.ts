import {
  TableColumn,
  type MigrationInterface,
  type QueryRunner,
} from "typeorm"

export class LayoutPublicationSnapshots1700000006000
  implements MigrationInterface
{
  name = "LayoutPublicationSnapshots1700000006000"

  async up(queryRunner: QueryRunner) {
    const table = await queryRunner.getTable("resource_records")
    if (!table) {
      throw new Error(
        "Cannot add layout publication snapshots: resource_records is missing.",
      )
    }
    const dateType =
      queryRunner.connection.options.type === "postgres"
        ? "timestamp"
        : "datetime"
    const columns = [
      new TableColumn({
        name: "publishedData",
        type: "text",
        isNullable: true,
      }),
      new TableColumn({
        name: "publishedName",
        type: "varchar",
        length: "180",
        isNullable: true,
      }),
      new TableColumn({
        name: "publishedVersion",
        type: "integer",
        isNullable: true,
      }),
      new TableColumn({
        name: "publishedAt",
        type: dateType,
        isNullable: true,
      }),
    ]
    for (const column of columns) {
      const currentTable = await queryRunner.getTable("resource_records")
      if (!currentTable?.findColumnByName(column.name)) {
        await queryRunner.addColumn("resource_records", column)
      }
    }
  }

  async down(queryRunner: QueryRunner) {
    const table = await queryRunner.getTable("resource_records")
    if (!table) return
    for (const name of [
      "publishedAt",
      "publishedVersion",
      "publishedName",
      "publishedData",
    ]) {
      const column = table.findColumnByName(name)
      if (column) await queryRunner.dropColumn(table, column)
    }
  }
}
