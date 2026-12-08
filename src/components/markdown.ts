import MarkdownIt from "markdown-it"

const markdown = new MarkdownIt({
  html: false,
  linkify: false,
  breaks: true,
})

export function renderMarkdown(content: string) {
  return content.trim() ? markdown.render(content) : ""
}
