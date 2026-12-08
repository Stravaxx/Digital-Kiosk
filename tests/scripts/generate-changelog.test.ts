import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const scriptPath = fileURLToPath(
  new URL("../../scripts/generate-changelog.cjs", import.meta.url),
)

describe("generate-changelog", () => {
  it("reports added and deleted lines and files for a release range", () => {
    const repository = mkdtempSync(path.join(tmpdir(), "dk-changelog-test-"))
    const runGit = (args: string[]) =>
      execFileSync("git", args, { cwd: repository, stdio: "ignore" })

    try {
      runGit(["init", "-q"])
      runGit(["config", "user.name", "Digital Kiosk Test"])
      runGit(["config", "user.email", "test@example.invalid"])
      writeFileSync(path.join(repository, "existing.txt"), "old\nremove\n")
      runGit(["add", "existing.txt"])
      runGit(["commit", "-m", "base"])
      runGit(["tag", "v0"])

      writeFileSync(path.join(repository, "existing.txt"), "new\n")
      writeFileSync(path.join(repository, "added.txt"), "added\n")
      runGit(["add", "existing.txt", "added.txt"])
      runGit(["commit", "-m", "release"])

      const output = execFileSync(
        process.execPath,
        [scriptPath, "--from", "v0", "--to", "HEAD", "--stats-only"],
        { cwd: repository, encoding: "utf8" },
      )

      expect(output).toContain("Lignes ajoutées : 2")
      expect(output).toContain("Lignes supprimées : 2")
      expect(output).toContain("Fichiers ajoutés : 1")
      expect(output).toContain("Fichiers supprimés : 0")
      expect(output).toContain("Fichiers modifiés : 1")
      expect(output).toContain("Fichiers renommés : 0")
    } finally {
      rmSync(repository, { recursive: true, force: true })
    }
  })
})
