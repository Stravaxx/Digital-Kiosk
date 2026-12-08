import { DataSource } from "typeorm"
import { afterEach, describe, expect, it } from "vitest"
import { entities, User } from "../../server/db/entities.js"
import { baselineSynchronizedSqliteSchema } from "../../server/db/migration-baseline.js"
import { InitialPlatform1700000000000 } from "../../server/db/migrations/1700000000000-InitialPlatform.js"
import { ExpandUserRole1700000001000 } from "../../server/db/migrations/1700000001000-ExpandUserRole.js"
import { ProfileAndPasswordRecovery1700000002000 } from "../../server/db/migrations/1700000002000-ProfileAndPasswordRecovery.js"
import { PairingTicketFingerprint1700000003000 } from "../../server/db/migrations/1700000003000-PairingTicketFingerprint.js"
import { MultiInstance1700000004000 } from "../../server/db/migrations/1700000004000-MultiInstance.js"
import { UniqueInstanceName1700000005000 } from "../../server/db/migrations/1700000005000-UniqueInstanceName.js"
import { LayoutPublicationSnapshots1700000006000 } from "../../server/db/migrations/1700000006000-LayoutPublicationSnapshots.js"
import { SessionClientMetadata1700000007000 } from "../../server/db/migrations/1700000007000-SessionUserAgent.js"

describe("user role migration", () => {
  let dataSource: DataSource | undefined

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy()
    dataSource = undefined
  })

  describe("layout publication migration", () => {
    let dataSource: DataSource | undefined

    afterEach(async () => {
      if (dataSource?.isInitialized) await dataSource.destroy()
      dataSource = undefined
    })

    it("adds nullable publication snapshots without changing existing layouts", async () => {
      dataSource = new DataSource({
        type: "better-sqlite3",
        database: ":memory:",
        entities: [],
        synchronize: false,
        logging: false,
      })
      await dataSource.initialize()
      const queryRunner = dataSource.createQueryRunner()
      await queryRunner.connect()
      try {
        await new InitialPlatform1700000000000().up(queryRunner)
        const data = JSON.stringify({ state: "active", widgets: [] })
        await queryRunner.query(
          `INSERT INTO resource_records
            (id, kind, name, data, version, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            "legacy-layout",
            "layout",
            "Accueil existant",
            data,
            3,
            new Date().toISOString(),
            new Date().toISOString(),
          ],
        )

        const migration = new LayoutPublicationSnapshots1700000006000()
        await migration.up(queryRunner)
        const columns = await queryRunner.getTable("resource_records")
        expect(columns?.findColumnByName("publishedData")?.isNullable).toBe(true)
        expect(columns?.findColumnByName("publishedName")?.isNullable).toBe(true)
        const rows = await queryRunner.query(
          "SELECT name, data, version, publishedData FROM resource_records WHERE id = ?",
          ["legacy-layout"],
        )
        expect(rows).toEqual([
          {
            name: "Accueil existant",
            data,
            version: 3,
            publishedData: null,
          },
        ])

        await migration.down(queryRunner)
        expect(
          (await queryRunner.getTable("resource_records"))?.findColumnByName(
            "publishedData",
          ),
        ).toBeUndefined()
      } finally {
        await queryRunner.release()
      }
    })
  })

  it("expands role IDs without losing data and blocks unsafe rollback", async () => {
    dataSource = new DataSource({
      type: "better-sqlite3",
      database: ":memory:",
      entities: [],
      synchronize: false,
      logging: false,
    })
    await dataSource.initialize()

    const queryRunner = dataSource.createQueryRunner()
    await queryRunner.connect()
    try {
      await new InitialPlatform1700000000000().up(queryRunner)
      await queryRunner.query(
        `INSERT INTO users
          (username, displayName, passwordHash, role, permissions, groupIds, disabled, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          "role-migration-user",
          "Utilisateur migration",
          "hash",
          "content-review-and-scheduling",
          "[]",
          "[]",
          0,
          new Date().toISOString(),
          new Date().toISOString(),
        ],
      )

      const migration = new ExpandUserRole1700000001000()
      await migration.up(queryRunner)
      const expandedColumn = (
        await queryRunner.getTable("users")
      )?.findColumnByName("role")
      const retainedUsers = await queryRunner.query(
        "SELECT username, role FROM users WHERE username = ?",
        ["role-migration-user"],
      )
      expect(expandedColumn?.length).toBe("40")
      expect(retainedUsers).toEqual([
        {
          username: "role-migration-user",
          role: "content-review-and-scheduling",
        },
      ])

      await expect(migration.down(queryRunner)).rejects.toThrow(
        "Cannot restore users.role to 20 characters while longer custom role IDs exist.",
      )
      await queryRunner.query("UPDATE users SET role = ? WHERE username = ?", [
        "viewer",
        "role-migration-user",
      ])
      await migration.down(queryRunner)
      const restoredColumn = (
        await queryRunner.getTable("users")
      )?.findColumnByName("role")
      expect(restoredColumn?.length).toBe("20")
    } finally {
      await queryRunner.release()
    }
  })

  it("adds profile and recovery storage to an existing V1-compatible schema", async () => {
    dataSource = new DataSource({
      type: "better-sqlite3",
      database: ":memory:",
      entities: [],
      synchronize: false,
      logging: false,
    })
    await dataSource.initialize()
    const queryRunner = dataSource.createQueryRunner()
    await queryRunner.connect()
    try {
      await new InitialPlatform1700000000000().up(queryRunner)
      await queryRunner.query(
        `INSERT INTO users
          (username, displayName, passwordHash, role, permissions, groupIds, disabled, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          "legacy-profile-user",
          "Compte V1",
          "legacy-hash",
          "admin",
          "[]",
          "[]",
          0,
          new Date().toISOString(),
          new Date().toISOString(),
        ],
      )
      await new ExpandUserRole1700000001000().up(queryRunner)
      await new ProfileAndPasswordRecovery1700000002000().up(queryRunner)

      const row = await queryRunner.query(
        "SELECT username, displayName, role, locale FROM users WHERE username = ?",
        ["legacy-profile-user"],
      )
      expect(row).toEqual([
        {
          username: "legacy-profile-user",
          displayName: "Compte V1",
          role: "admin",
          locale: "fr",
        },
      ])
      expect(await queryRunner.hasTable("password_reset_tokens")).toBe(true)
      expect(
        (await queryRunner.getTable("password_reset_tokens"))?.findColumnByName(
          "idHash",
        )?.length,
      ).toBe("64")
    } finally {
      await queryRunner.release()
    }
  })

  it("renames pairing attempts and adds a nullable legacy-safe fingerprint", async () => {
    dataSource = new DataSource({
      type: "better-sqlite3",
      database: ":memory:",
      entities: [],
      synchronize: false,
      logging: false,
    })
    await dataSource.initialize()
    const queryRunner = dataSource.createQueryRunner()
    await queryRunner.connect()
    try {
      await new InitialPlatform1700000000000().up(queryRunner)
      await queryRunner.query(
        `INSERT INTO pairing_tickets
          (id, deviceId, deviceName, platform, publicKey, pinHash, nonceHash,
           state, attempts, approvedBy, screenId, expiresAt, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          "pairing-migration-ticket",
          "legacy-device",
          "Legacy Player",
          "test",
          "legacy-public-key",
          "pin-hash",
          "nonce-hash",
          "pending",
          3,
          null,
          null,
          new Date(Date.now() + 60_000).toISOString(),
          new Date().toISOString(),
          new Date().toISOString(),
        ],
      )

      const migration = new PairingTicketFingerprint1700000003000()
      await migration.up(queryRunner)
      const migrated = await queryRunner.query(
        `SELECT attemptCount, deviceFingerprint
         FROM pairing_tickets
         WHERE id = ?`,
        ["pairing-migration-ticket"],
      )
      expect(migrated).toEqual([{ attemptCount: 3, deviceFingerprint: null }])

      await migration.down(queryRunner)
      const restored = await queryRunner.query(
        "SELECT attempts FROM pairing_tickets WHERE id = ?",
        ["pairing-migration-ticket"],
      )
      expect(restored).toEqual([{ attempts: 3 }])
    } finally {
      await queryRunner.release()
    }
  })

  it("baselines a complete synchronized schema and applies tenant backfills once", async () => {
    dataSource = new DataSource({
      type: "better-sqlite3",
      database: ":memory:",
      entities,
      migrations: [
        InitialPlatform1700000000000,
        ExpandUserRole1700000001000,
        ProfileAndPasswordRecovery1700000002000,
        PairingTicketFingerprint1700000003000,
        MultiInstance1700000004000,
        UniqueInstanceName1700000005000,
        SessionClientMetadata1700000007000,
      ],
      synchronize: true,
      logging: false,
    })
    await dataSource.initialize()
    await dataSource.getRepository(User).save({
      username: "synchronized-user",
      displayName: "Utilisateur synchronisé",
      passwordHash: "hash",
      role: "admin",
      locale: "fr",
      permissions: [],
      groupIds: [],
      disabled: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    const baselined = await baselineSynchronizedSqliteSchema(dataSource)
    expect(baselined).toEqual([
      "InitialPlatform1700000000000",
      "ExpandUserRole1700000001000",
      "ProfileAndPasswordRecovery1700000002000",
      "PairingTicketFingerprint1700000003000",
      "SessionClientMetadata1700000007000",
    ])

    const applied = await dataSource.runMigrations({ transaction: "all" })
    expect(applied.map((migration) => migration.name)).toEqual([
      "MultiInstance1700000004000",
      "UniqueInstanceName1700000005000",
    ])
    const queryRunner = dataSource.createQueryRunner()
    await queryRunner.connect()
    try {
      await new MultiInstance1700000004000().up(queryRunner)
    } finally {
      await queryRunner.release()
    }
    expect(
      await dataSource.query(
        "SELECT instanceId, username, role FROM instance_memberships",
      ),
    ).toEqual([
      {
        instanceId: "default",
        username: "synchronized-user",
        role: "admin",
      },
    ])

    expect(await baselineSynchronizedSqliteSchema(dataSource)).toEqual([])
    expect(await dataSource.runMigrations({ transaction: "all" })).toEqual([])
    expect(
      await dataSource.query("SELECT COUNT(*) AS count FROM instances"),
    ).toEqual([{ count: 1 }])
  })

  it("refuses to baseline a partial unversioned schema", async () => {
    dataSource = new DataSource({
      type: "better-sqlite3",
      database: ":memory:",
      entities: [],
      migrations: [
        InitialPlatform1700000000000,
        ExpandUserRole1700000001000,
        ProfileAndPasswordRecovery1700000002000,
        PairingTicketFingerprint1700000003000,
        MultiInstance1700000004000,
        UniqueInstanceName1700000005000,
        SessionClientMetadata1700000007000,
      ],
      synchronize: false,
      logging: false,
    })
    await dataSource.initialize()
    await dataSource.query("CREATE TABLE users (username TEXT PRIMARY KEY)")

    await expect(baselineSynchronizedSqliteSchema(dataSource)).rejects.toThrow(
      "unversioned, incomplete schema; refusing to baseline it",
    )
    expect(
      await dataSource.query(
        "SELECT name FROM sqlite_master WHERE name = 'users'",
      ),
    ).toEqual([{ name: "users" }])
  })
})
