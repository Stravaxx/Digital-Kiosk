import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MarkdownPreview } from "../../src/components/MarkdownPreview"
import { renderMarkdown } from "../../src/components/markdown"

describe("renderMarkdown", () => {
  it("formats Markdown while rendering raw HTML as text", () => {
    expect(
      renderMarkdown("**Important**\n\n<img src=x onerror=alert(1)>"),
    ).toBe(
      "<p><strong>Important</strong></p>\n<p>&lt;img src=x onerror=alert(1)&gt;</p>\n",
    )
  })

  it("does not create links with unsafe protocols", () => {
    expect(renderMarkdown("[unsafe](javascript:alert(1))")).not.toContain("<a ")
  })

  it("formats the editable caption preview and announces it accessibly", () => {
    const preview = renderToStaticMarkup(
      createElement(MarkdownPreview, {
        content: "**Open today**",
        label: "Caption preview",
        emptyMessage: "No caption",
      }),
    )
    expect(preview).toContain('aria-label="Caption preview"')
    expect(preview).toContain("<strong>Open today</strong>")
  })
})
