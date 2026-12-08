import { readFile } from "node:fs/promises"
import { join } from "node:path"

type PackageManifest = {
  name: string
  version: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

type PackageLock = {
  packages?: Record<string, {
    version?: string
    dev?: boolean
    optional?: boolean
  }>
}

export async function readProjectVersion() {
  const manifest = JSON.parse(
    await readFile(join(process.cwd(), "package.json"), "utf8"),
  ) as PackageManifest
  return manifest.version
}

export async function readNodePackages() {
  const manifest = JSON.parse(
    await readFile(join(process.cwd(), "package.json"), "utf8"),
  ) as PackageManifest

  let lock: PackageLock | undefined
  try {
    lock = (JSON.parse(
      await readFile(join(process.cwd(), "package-lock.json"), "utf8"),
    ) as PackageLock)
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== "ENOENT"
    ) {
      throw error
    }
  }

  const packages = lock?.packages
    ? Object.entries(lock.packages)
        .filter(
          ([path, value]) => path.startsWith("node_modules/") && value.version,
        )
        .map(([path, value]) => ({
          name: path.slice("node_modules/".length),
          version: value.version!,
          development: value.dev === true,
          optional: value.optional === true,
        }))
        .sort((left, right) => left.name.localeCompare(right.name))
    : [
        ...Object.entries(manifest.dependencies || {}).map(
          ([name, version]) => ({
            name,
            version,
            development: false,
            optional: false,
          }),
        ),
        ...Object.entries(manifest.devDependencies || {}).map(
          ([name, version]) => ({
            name,
            version,
            development: true,
            optional: false,
          }),
        ),
      ].sort((left, right) => left.name.localeCompare(right.name))

  return {
    application: manifest.name,
    version: manifest.version,
    source: lock ? "package-lock.json" : "package.json",
    packages,
  }
}
