import type { MigrationInterface, QueryRunner } from "typeorm"

export class ExpandUserRole1700000001000 implements MigrationInterface {
  name = "ExpandUserRole1700000001000"

  async up(queryRunner: QueryRunner) {
    const table = await queryRunner.getTable("users")
    const roleColumn = table?.findColumnByName("role")
    if (!table || !roleColumn) {
      throw new Error(
        "Cannot expand users.role: users table or role column is missing.",
      )
    }
    const expandedRoleColumn = roleColumn.clone()
    expandedRoleColumn.length = "40"
    await queryRunner.changeColumn(table, roleColumn, expandedRoleColumn)
  }

  async down(queryRunner: QueryRunner) {
    const table = await queryRunner.getTable("users")
    const roleColumn = table?.findColumnByName("role")
    if (!table || !roleColumn) {
      throw new Error(
        "Cannot restore users.role: users table or role column is missing.",
      )
    }
    const oversizedRoles: Array<{ role: string }> = await queryRunner.query(
      "SELECT role FROM users WHERE LENGTH(role) > 20 LIMIT 1",
    )
    if (oversizedRoles.length > 0) {
      throw new Error(
        "Cannot restore users.role to 20 characters while longer custom role IDs exist.",
      )
    }
    const restoredRoleColumn = roleColumn.clone()
    restoredRoleColumn.length = "20"
    await queryRunner.changeColumn(table, roleColumn, restoredRoleColumn)
  }
}
