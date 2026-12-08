import { TableColumn, type MigrationInterface, type QueryRunner } from "typeorm"

export class PairingTicketFingerprint1700000003000
  implements MigrationInterface
{
  name = "PairingTicketFingerprint1700000003000"

  async up(queryRunner: QueryRunner) {
    const table = await queryRunner.getTable("pairing_tickets")
    const attempts = table?.findColumnByName("attempts")
    if (!table || !attempts) {
      throw new Error(
        "Cannot migrate pairing tickets: table or attempts column is missing.",
      )
    }
    if (!table.findColumnByName("attemptCount")) {
      await queryRunner.renameColumn(table, attempts, "attemptCount")
    }
    const updatedTable = await queryRunner.getTable("pairing_tickets")
    if (updatedTable && !updatedTable.findColumnByName("deviceFingerprint")) {
      await queryRunner.addColumn(
        updatedTable,
        new TableColumn({
          name: "deviceFingerprint",
          type: "varchar",
          length: "64",
          isNullable: true,
        }),
      )
    }
  }

  async down(queryRunner: QueryRunner) {
    const table = await queryRunner.getTable("pairing_tickets")
    if (!table) {
      throw new Error("Cannot roll back pairing tickets: table is missing.")
    }
    const fingerprint = table.findColumnByName("deviceFingerprint")
    if (fingerprint) await queryRunner.dropColumn(table, fingerprint)
    const updatedTable = await queryRunner.getTable("pairing_tickets")
    const attemptCount = updatedTable?.findColumnByName("attemptCount")
    if (updatedTable && attemptCount) {
      await queryRunner.renameColumn(updatedTable, attemptCount, "attempts")
    }
  }
}
