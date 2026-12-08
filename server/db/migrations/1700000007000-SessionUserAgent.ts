import {
  TableColumn,
  TableIndex,
  type MigrationInterface,
  type QueryRunner,
} from "typeorm"

export class SessionClientMetadata1700000007000 implements MigrationInterface {
  name = "SessionClientMetadata1700000007000"

  async up(queryRunner: QueryRunner) {
    await queryRunner.addColumn(
      "sessions",
      new TableColumn({
        name: "publicId",
        type: "varchar",
        length: "36",
        isNullable: true,
      }),
    )
    await queryRunner.addColumn(
      "sessions",
      new TableColumn({
        name: "userAgent",
        type: "varchar",
        length: "512",
        isNullable: true,
      }),
    )
    await queryRunner.createIndex(
      "sessions",
      new TableIndex({
        name: "idx_sessions_public_id",
        columnNames: ["publicId"],
        isUnique: true,
      }),
    )
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.dropIndex("sessions", "idx_sessions_public_id")
    await queryRunner.dropColumn("sessions", "userAgent")
    await queryRunner.dropColumn("sessions", "publicId")
  }
}
