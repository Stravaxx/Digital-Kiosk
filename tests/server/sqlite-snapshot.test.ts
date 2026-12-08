import { mkdtemp, rm } from "node:fs/promises"
import Database from "better-sqlite3"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  createSqliteSnapshot,
  restoreSqliteSnapshot,
} from "../../server/db/sqlite-snapshot.js"

describe("SQLite snapshots", () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true })
    directory = undefined
  })

  it("creates a private integrity-checked backup and restores only to a new file", async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-snapshot-"))
    const sourcePath = join(directory, "source.sqlite")
    const backupPath = join(directory, "backup.sqlite")
    const restoredPath = join(directory, "restored.sqlite")
    const source = new Database(sourcePath)
    source.exec(
      "CREATE TABLE migration_fixture (id TEXT PRIMARY KEY, value TEXT)",
    )
    source
      .prepare("INSERT INTO migration_fixture VALUES (?, ?)")
      .run("fixture-1", "anonymized-record")
    source.close()

    await createSqliteSnapshot(sourcePath, backupPath)
    await restoreSqliteSnapshot(backupPath, restoredPath)
    const restored = new Database(restoredPath, { readonly: true })
    try {
      expect(
        restored.prepare("SELECT id, value FROM migration_fixture").all(),
      ).toEqual([{ id: "fixture-1", value: "anonymized-record" }])
      expect(restored.pragma("integrity_check", { simple: true })).toBe("ok")
    } finally {
      restored.close()
    }
    await expect(createSqliteSnapshot(sourcePath, backupPath)).rejects.toThrow()
    await expect(createSqliteSnapshot(sourcePath, sourcePath)).rejects.toThrow(
      "La sauvegarde doit utiliser un fichier distinct.",
    )
  })
})
