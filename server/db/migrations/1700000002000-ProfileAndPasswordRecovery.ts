import {
  Table,
  TableColumn,
  TableIndex,
  type MigrationInterface,
  type QueryRunner,
} from "typeorm"

export class ProfileAndPasswordRecovery1700000002000
  implements MigrationInterface
{
  name = "ProfileAndPasswordRecovery1700000002000"

  async up(queryRunner: QueryRunner) {
    const users = await queryRunner.getTable("users")
    if (!users)
      throw new Error("Cannot add profile settings: users table is missing.")
    if (!users.findColumnByName("locale")) {
      await queryRunner.addColumn(
        users,
        new TableColumn({
          name: "locale",
          type: "varchar",
          length: "35",
          isNullable: false,
          default: "'fr'",
        }),
      )
    }

    if (!(await queryRunner.hasTable("password_reset_tokens"))) {
      const dateType =
        queryRunner.connection.options.type === "postgres"
          ? "timestamp"
          : "datetime"
      await queryRunner.createTable(
        new Table({
          name: "password_reset_tokens",
          columns: [
            new TableColumn({
              name: "idHash",
              type: "varchar",
              length: "64",
              isPrimary: true,
            }),
            new TableColumn({
              name: "username",
              type: "varchar",
              length: "80",
            }),
            new TableColumn({ name: "expiresAt", type: dateType }),
            new TableColumn({
              name: "usedAt",
              type: dateType,
              isNullable: true,
            }),
            new TableColumn({ name: "createdAt", type: dateType }),
          ],
          indices: [
            new TableIndex({
              name: "idx_password_reset_username",
              columnNames: ["username"],
            }),
          ],
        }),
      )
    }
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.dropTable("password_reset_tokens", true)
    const users = await queryRunner.getTable("users")
    const locale = users?.findColumnByName("locale")
    if (users && locale) await queryRunner.dropColumn(users, locale)
  }
}
