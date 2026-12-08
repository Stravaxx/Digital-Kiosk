import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { EmptyState } from "../../src/components/ui"

const stylesheet = readFileSync(
  new URL("../../src/index.css", import.meta.url),
  "utf8",
)

describe("shared loading state", () => {
  it("keeps a named accessible status while hiding decorative skeletons", () => {
    const markup = renderToStaticMarkup(
      createElement(EmptyState, {
        title: "Chargement des lecteurs",
        description: "Lecture des lecteurs disponibles.",
        loading: true,
      }),
    )

    expect(markup).toContain('role="status"')
    expect(markup).toContain('aria-busy="true"')
    expect(markup).toContain('aria-label="Chargement des lecteurs"')
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).toContain("Chargement des lecteurs")
    expect(markup.match(/class="skeleton /g)).toHaveLength(7)
  })

  it("styles responsive themed skeletons and honors reduced motion", () => {
    expect(stylesheet).toContain("var(--surface-raised)")
    expect(stylesheet).toContain("@media (max-width: 520px)")
    expect(stylesheet).toContain("@media (prefers-reduced-motion: reduce)")
    expect(stylesheet).toContain("animation: skeleton 1.8s infinite linear")
    expect(stylesheet).toContain("@keyframes skeleton")
  })
})
