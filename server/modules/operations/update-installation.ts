import { createHash, randomUUID } from "node:crypto"
import { createWriteStream, existsSync } from "node:fs"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { spawn } from "node:child_process"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import type { FastifyInstance } from "fastify"
import type { AppConfig } from "../../config.js"
import { AppError } from "../../security/errors.js"

const maxServerArchiveBytes = 2 * 1024 * 1024 * 1024

export interface ServerUpdateArtifact {
  version: string
  downloadUrl: string
  sha256: string
  platform?: string
}

export function currentUpdatePlatform() {
  return `${process.platform}-${process.arch}`
}

export async function fetchUpdateResource(
  value: string | URL,
  init: RequestInit,
) {
  const origin = new URL(value)
  let url = origin
  for (let hop = 0; hop <= 3; hop += 1) {
    const response = await fetch(url, { ...init, redirect: "manual" })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response
    const location = response.headers.get("location")
    if (!location || hop === 3) break
    const next = new URL(location, url)
    const isGithubAssetHost =
      ["github.com", "api.github.com"].includes(origin.hostname) &&
      ["release-assets.githubusercontent.com", "objects.githubusercontent.com"].includes(
        next.hostname,
      )
    if (
      next.protocol !== "https:" ||
      next.username ||
      next.password ||
      next.hash ||
      (next.hostname !== url.hostname && !isGithubAssetHost)
    ) {
      throw new Error("Update resource redirected to an untrusted URL.")
    }
    url = next
  }
  throw new Error("Update resource exceeded the redirect limit.")
}

export function supportsManagedUpdate(
  config: AppConfig,
  artifact?: ServerUpdateArtifact,
) {
  if (
    !config.updateInstallEnabled ||
    !config.updates ||
    config.db.driver !== "sqlite"
  ) {
    return false
  }
  if (!existsSync(join(process.cwd(), "scripts", "update-managed-worker.cjs"))) {
    return false
  }
  if (!artifact) return true
  return (
    artifact.platform === currentUpdatePlatform() &&
    new URL(artifact.downloadUrl).pathname.endsWith(".tar.gz")
  )
}

function updateDirectory(config: AppConfig) {
  return join(config.dataDir, "updates")
}

export function updateStatePath(config: AppConfig) {
  return join(updateDirectory(config), "state.json")
}

async function persistManagedUpdateState(
  statePath: string,
  state: Record<string, unknown>,
) {
  await mkdir(dirname(statePath), { recursive: true, mode: 0o700 })
  const temporaryPath = `${statePath}.${randomUUID()}.tmp`
  await writeFile(temporaryPath, JSON.stringify(state), { mode: 0o600 })
  await rename(temporaryPath, statePath)
}

export async function readManagedUpdateState(config: AppConfig) {
  try {
    const content = await readFile(updateStatePath(config), "utf8")
    const state: unknown = JSON.parse(content)
    if (!state || typeof state !== "object" || Array.isArray(state)) {
      throw new Error("Stored update state is not an object.")
    }
    return state as Record<string, unknown>
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    throw new AppError(
      500,
      "UPDATE_STATE_UNAVAILABLE",
      "L’état local de la mise à jour ne peut pas être lu.",
    )
  }
}

async function downloadAndVerifyArtifact(
  config: AppConfig,
  artifact: ServerUpdateArtifact,
) {
  const url = new URL(artifact.downloadUrl)
  if (url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw new AppError(
      502,
      "UPDATE_ARTIFACT_URL_INVALID",
      "L’URL de l’artefact serveur doit être HTTPS et ne contenir aucun identifiant.",
    )
  }
  if (!url.pathname.endsWith(".tar.gz")) {
    throw new AppError(
      502,
      "UPDATE_ARTIFACT_FORMAT_UNSUPPORTED",
      "L’artefact serveur doit être une archive .tar.gz prise en charge.",
    )
  }

  let response: Response
  try {
    response = await fetchUpdateResource(url, {
      headers: { Accept: "application/octet-stream" },
      signal: AbortSignal.timeout(120_000),
    })
  } catch {
    throw new AppError(
      502,
      "UPDATE_ARTIFACT_UNAVAILABLE",
      "L’artefact signé n’a pas pu être téléchargé.",
    )
  }
  if (!response.ok || !response.body) {
    throw new AppError(
      502,
      "UPDATE_ARTIFACT_UNAVAILABLE",
      `Le fournisseur a répondu avec le statut ${response.status}.`,
    )
  }
  const declaredSize = Number(response.headers.get("content-length"))
  if (Number.isFinite(declaredSize) && declaredSize > maxServerArchiveBytes) {
    throw new AppError(
      413,
      "UPDATE_ARTIFACT_TOO_LARGE",
      "L’archive dépasse la taille maximale autorisée de 2 Gio.",
    )
  }

  const directory = updateDirectory(config)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const archivePath = join(directory, `server-${randomUUID()}.tar.gz`)
  const hash = createHash("sha256")
  let receivedBytes = 0
  const verifyStream = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      receivedBytes += chunk.length
      if (receivedBytes > maxServerArchiveBytes) {
        callback(new Error("Update artifact exceeded the maximum size."))
        return
      }
      hash.update(chunk)
      callback(null, chunk)
    },
  })
  try {
    await pipeline(
      Readable.fromWeb(
        response.body as import("node:stream/web").ReadableStream<Uint8Array>,
      ),
      verifyStream,
      createWriteStream(archivePath, { flags: "wx", mode: 0o600 }),
    )
  } catch {
    await rm(archivePath, { force: true })
    throw new AppError(
      502,
      "UPDATE_ARTIFACT_DOWNLOAD_FAILED",
      "Le téléchargement de l’artefact n’a pas abouti.",
    )
  }
  if (hash.digest("hex") !== artifact.sha256.toLowerCase()) {
    await rm(archivePath, { force: true })
    throw new AppError(
      502,
      "UPDATE_CHECKSUM_INVALID",
      "L’empreinte SHA-256 de l’artefact ne correspond pas au manifeste signé.",
    )
  }
  return archivePath
}

async function launchWorker(
  app: FastifyInstance,
  action: "install" | "rollback",
  artifact?: ServerUpdateArtifact,
) {
  const root = process.cwd()
  const workerPath = join(root, "scripts", "update-managed-worker.cjs")
  const statePath = updateStatePath(app.config)
  const archivePath = artifact
    ? await downloadAndVerifyArtifact(app.config, artifact)
    : undefined
  if (action === "install" && artifact) {
    await persistManagedUpdateState(
      statePath,
      {
        state: "installing",
        version: artifact.version,
        startedAt: new Date().toISOString(),
        progress: 0,
      },
    )
  }
  const args =
    action === "install"
      ? [
          workerPath,
          action,
          root,
          archivePath!,
          artifact!.version,
          statePath,
          String(process.pid),
          app.config.db.sqlitePath,
          app.config.importsDir,
        ]
      : [workerPath, action, root, statePath, String(process.pid)]
  const child = spawn(process.execPath, args, {
    cwd: root,
    detached: true,
    env: process.env,
    stdio: "ignore",
    windowsHide: true,
  })
  await new Promise<void>((resolve, reject) => {
    child.once("spawn", resolve)
    child.once("error", reject)
  }).catch(async (error) => {
    if (archivePath) await rm(archivePath, { force: true })
    if (action === "install" && artifact) {
      await persistManagedUpdateState(
        statePath,
        {
          state: "failed",
          version: artifact.version,
          completedAt: new Date().toISOString(),
          progress: 0,
          error: error.message,
          rollbackAvailable: false,
        },
      )
    }
    throw new AppError(
      500,
      "UPDATE_WORKER_START_FAILED",
      `Le processus d’installation n’a pas pu démarrer : ${error.message}`,
    )
  })
  child.unref()
  return { statePath, archivePath, workerPid: child.pid }
}

export async function startManagedInstall(
  app: FastifyInstance,
  artifact: ServerUpdateArtifact,
) {
  if (!supportsManagedUpdate(app.config, artifact)) {
    throw new AppError(
      409,
      "UPDATE_INSTALLATION_UNAVAILABLE",
      "L’installation serveur est disponible uniquement pour une archive signée correspondant à la plateforme et au mode CLI géré.",
    )
  }
  return launchWorker(app, "install", artifact)
}

export async function startManagedRollback(app: FastifyInstance) {
  if (!supportsManagedUpdate(app.config)) {
    throw new AppError(
      409,
      "UPDATE_INSTALLATION_UNAVAILABLE",
      "Le retour arrière serveur nécessite le mode CLI géré.",
    )
  }
  const state = await readManagedUpdateState(app.config)
  const backupPath =
    typeof state?.backupPath === "string" ? resolve(state.backupPath) : ""
  const expectedDirectory = resolve(updateDirectory(app.config))
  const backupRelativePath = backupPath
    ? relative(expectedDirectory, backupPath)
    : ""
  if (
    state?.state !== "installed" ||
    state.rollbackAvailable !== true ||
    !backupPath ||
    isAbsolute(backupRelativePath) ||
    backupRelativePath.startsWith("..") ||
    !backupRelativePath.startsWith("backup-")
  ) {
    throw new AppError(
      409,
      "UPDATE_ROLLBACK_UNAVAILABLE",
      "Aucune sauvegarde du code serveur n’est disponible pour le retour arrière.",
    )
  }
  await persistManagedUpdateState(updateStatePath(app.config), {
    ...state,
    state: "rolling-back",
    rollbackRequestedAt: new Date().toISOString(),
    progress: 0,
  })
  try {
    return await launchWorker(app, "rollback")
  } catch (error) {
    await persistManagedUpdateState(updateStatePath(app.config), state)
    throw error
  }
}
