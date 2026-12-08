import { chmod, mkdir, open, rm } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import Database from "better-sqlite3"

export async function createSqliteSnapshot(
  sourcePath: string,
  targetPath: string,
) {
  const source = resolve(sourcePath)
  const target = resolve(targetPath)
  if (source === target)
    throw new Error("La sauvegarde doit utiliser un fichier distinct.")
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const database = new Database(source, { readonly: true, fileMustExist: true })
  let targetCreated = false
  try {
    const targetFile = await open(target, "wx", 0o600)
    targetCreated = true
    await targetFile.close()
    await database.backup(target)
    await chmod(target, 0o600)
    const snapshot = new Database(target, {
      readonly: true,
      fileMustExist: true,
    })
    try {
      const integrity = snapshot.pragma("integrity_check", { simple: true })
      if (integrity !== "ok") {
        throw new Error("La sauvegarde SQLite échoue au contrôle d’intégrité.")
      }
    } finally {
      snapshot.close()
    }
  } catch (error) {
    if (targetCreated) await rm(target, { force: true })
    throw error
  } finally {
    database.close()
  }
}

export async function restoreSqliteSnapshot(
  snapshotPath: string,
  targetPath: string,
) {
  await createSqliteSnapshot(snapshotPath, targetPath)
}
